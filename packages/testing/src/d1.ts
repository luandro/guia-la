// Local stand-in for Cloudflare D1, built on node:sqlite, covering the surface
// drizzle-orm/d1 calls: prepare/bind/first/all/raw/run, batch and exec.
// It rejects what D1 rejects, so a test that passes here is not looser than
// production. Limits read from https://developers.cloudflare.com/d1/platform/limits/
// on 2026-12-06: 100 bound parameters per query, 100,000 bytes per SQL
// statement (also for each statement inside a batch), 50 queries per Worker
// invocation on Free (1000 on Paid), where one db.batch() call counts as ONE
// query. D1 has no interactive transactions; batch is the only atomic path.
// Foreign keys are always enforced; there is no option to turn them off.
import { DatabaseSync } from "node:sqlite";

import { d1Error as fail, scan } from "./d1-sql";

export interface D1Options {
  /** Backing SQLite file. Default ":memory:". */
  filename?: string;
  /** Default 100. */
  maxBoundParameters?: number;
  /** Per invocation (see resetInvocation). Default 50 (Free); Paid is 1000. */
  maxQueriesPerInvocation?: number;
  /** Bytes of SQL text. Default 100000. */
  maxStatementBytes?: number;
}

export interface D1Meta {
  served_by: string;
  duration: number;
  /** Rows changed by the statement itself (sqlite3_changes): trigger rows excluded. */
  changes: number;
  last_row_id: number;
  changed_db: boolean;
  /**
   * A LOWER BOUND. node:sqlite exposes no sqlite3_stmt_status scan counters,
   * so this is the number of rows the statement returned. D1 also counts rows
   * scanned by the query plan, so real values are higher. Tests must never
   * assert an upper bound on rows_read.
   */
  rows_read: number;
  /** Rows written including trigger writes (sqlite total_changes delta). */
  rows_written: number;
}

type Row = Record<string, unknown>;
export interface D1Result<T = Row> {
  success: true;
  results: T[];
  meta: D1Meta;
}

type SqlValue = null | number | string | Uint8Array;
interface Executed {
  rows: unknown[][];
  cols: string[];
  meta: D1Meta;
}

function toSql(value: unknown): SqlValue {
  if (value === undefined) {
    throw fail("Type 'undefined' not supported for value 'undefined'");
  }
  if (typeof value === "number" && !Number.isFinite(value)) {
    // The real binding JSON-serializes NaN and Infinity to null, which can turn
    // "(?1 IS NULL OR destination_id = ?1)" into a fail-open predicate.
    throw fail(`Bind value must be a finite number, got ${value}`);
  }
  if (
    value === null ||
    typeof value === "number" ||
    typeof value === "string"
  ) {
    return value;
  }
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(
      value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength),
    );
  }
  // The Worker binding also takes a plain byte array as a BLOB.
  if (
    Array.isArray(value) &&
    value.every((b) => Number.isInteger(b) && b >= 0 && b <= 255)
  ) {
    return new Uint8Array(value as number[]);
  }
  throw fail(`Unsupported bind value of type ${typeof value}`);
}

const plainValue = (v: unknown) =>
  v instanceof Uint8Array ? Array.from(v) : v;
const toRow = (cols: string[], row: unknown[]): Row =>
  Object.fromEntries(cols.map((name, i) => [name, plainValue(row[i])]));

interface Engine {
  charge(): void;
  reset(): void;
  close(): void;
  query(sql: string, values: readonly unknown[]): Executed;
  batch(items: { sql: string; values: readonly unknown[] }[]): Executed[];
  exec(sql: string): { count: number; duration: number };
}

function createEngine(
  o: Required<Omit<D1Options, "filename">> & { filename: string },
): Engine {
  const db = new DatabaseSync(o.filename, {
    enableForeignKeyConstraints: true,
  });
  db.exec("PRAGMA foreign_keys = ON");
  // changes() is the last INSERT/UPDATE/DELETE's own count (triggers excluded)
  // but keeps its old value across statements that change nothing, so it is
  // only trusted when total_changes() moved.
  const probe = db.prepare(
    "SELECT changes() AS ch, total_changes() AS c, last_insert_rowid() AS r",
  );
  // Read as bigint: a row id above 2^53 would otherwise make every later probe throw.
  probe.setReadBigInts(true);
  const snapshot = () => {
    const p = probe.get() as { ch: bigint; c: bigint; r: bigint };
    return { ch: Number(p.ch), c: Number(p.c), r: Number(p.r) };
  };
  const fkProbe = db.prepare("PRAGMA foreign_keys");
  const tooLong = () =>
    fail(`SQL statement too long: over ${o.maxStatementBytes} bytes`);
  let queries = 0;

  // Backstop behind the scanner: no entry point may leave a transaction open
  // or foreign keys off, whatever SQL text got through.
  const verify = () => {
    if (db.isTransaction) {
      db.exec("ROLLBACK");
      throw fail("statement left a transaction open; rolled back");
    }
    if ((fkProbe.get() as { foreign_keys: number }).foreign_keys !== 1) {
      db.exec("PRAGMA foreign_keys = ON");
      throw fail("foreign_keys was switched off; restored ON");
    }
  };

  // Validates one prepared statement and returns its sqlite bind values.
  const check = (sql: string, values: readonly unknown[]): SqlValue[] => {
    if (Buffer.byteLength(sql) > o.maxStatementBytes) throw tooLong();
    const { statements, slots } = scan(sql);
    if (statements.length === 0) throw fail("empty SQL statement");
    if (statements.length > 1) {
      throw fail(
        "prepare() accepts one statement; use exec() or batch() for several",
      );
    }
    if (slots > o.maxBoundParameters || values.length > o.maxBoundParameters) {
      throw fail(
        `too many bound parameters: ${Math.max(slots, values.length)} (max ${o.maxBoundParameters} bound parameters per query)`,
      );
    }
    if (values.length !== slots) {
      throw fail(
        `Wrong number of parameter bindings for SQL query: expected ${slots}, got ${values.length}`,
      );
    }
    return values.map(toSql);
  };

  // Integers above 2^53 make node:sqlite throw on read ("Value is too large");
  // D1 returns a lossy JS number. Tests needing 64-bit ids should use TEXT.
  const execute = (sql: string, params: SqlValue[]): Executed => {
    const start = performance.now();
    const before = snapshot();
    const stmt = db.prepare(sql);
    const cols = stmt.columns().map((c) => c.name);
    stmt.setReturnArrays(true);
    let rows: unknown[][] = [];
    if (cols.length > 0) rows = stmt.all(...params) as unknown as unknown[][];
    else stmt.run(...params);
    const after = snapshot();
    const written = after.c - before.c;
    const meta: D1Meta = {
      served_by: "guia-la-testing-d1",
      duration: performance.now() - start,
      changes: written > 0 ? after.ch : 0,
      last_row_id: after.r,
      changed_db: written > 0,
      rows_read: rows.length,
      rows_written: written,
    };
    return { rows, cols, meta };
  };

  return {
    reset() {
      queries = 0;
    },
    close() {
      db.close();
    },
    charge() {
      if (++queries > o.maxQueriesPerInvocation) {
        throw fail(
          `Too many API requests by single Worker invocation (limit ${o.maxQueriesPerInvocation})`,
        );
      }
    },
    query(sql, values) {
      const out = execute(sql, check(sql, values));
      verify();
      return out;
    },
    // The only place a transaction opens. It stays in this closure: exec()
    // and prepare() reject transaction text, so callers cannot reach it.
    batch(items) {
      const prepared = items.map((i) => ({
        sql: i.sql,
        params: check(i.sql, i.values),
      }));
      db.exec("BEGIN");
      try {
        const out = prepared.map((p) => execute(p.sql, p.params));
        db.exec("COMMIT");
        verify();
        return out;
      } catch (error) {
        if (db.isTransaction) db.exec("ROLLBACK");
        throw error;
      }
    },
    // Framing differs from the Worker binding, which splits exec() input on
    // lines; the parity run in 07-0b compares the two. Here statements split
    // on ";" and the size limit applies to each executed segment, comments
    // included.
    exec(sql) {
      const start = performance.now();
      const { statements, extra, slots } = scan(sql);
      if (slots > 0)
        throw fail(
          "exec() does not accept bound parameters; use prepare().bind()",
        );
      if (
        [...statements, ...extra].some(
          (t) => Buffer.byteLength(t) > o.maxStatementBytes,
        )
      ) {
        throw tooLong();
      }
      db.exec(sql);
      verify();
      return { count: statements.length, duration: performance.now() - start };
    },
  };
}

// Statement state lives outside the class so tests cannot reach the engine or
// run a statement without charging it.
const internals = new WeakMap<
  D1PreparedStatement,
  { engine: Engine; sql: string; values: readonly unknown[] }
>();

function runCharged(stmt: D1PreparedStatement): Executed {
  const { engine, sql, values } = internals.get(stmt) as NonNullable<
    ReturnType<typeof internals.get>
  >;
  engine.charge();
  return engine.query(sql, values);
}

const toResult = <T>({ rows, cols, meta }: Executed): D1Result<T> => ({
  success: true,
  results: rows.map((r) => toRow(cols, r) as T),
  meta,
});

export class D1PreparedStatement {
  constructor(engine: Engine, sql: string, values: readonly unknown[]) {
    internals.set(this, { engine, sql, values });
  }

  bind(...values: unknown[]): D1PreparedStatement {
    const { engine, sql } = internals.get(this) as NonNullable<
      ReturnType<typeof internals.get>
    >;
    // Snapshot byte inputs now, as the Worker binding does, so later edits to
    // the caller's buffer do not change the bound value.
    const snap = values.map((v) =>
      v instanceof ArrayBuffer || ArrayBuffer.isView(v)
        ? toSql(v)
        : Array.isArray(v)
          ? [...v]
          : v,
    );
    return new D1PreparedStatement(engine, sql, snap);
  }

  async first<T = Row>(column?: string): Promise<T | null> {
    const { rows, cols } = runCharged(this);
    const row = rows[0];
    if (!row) return null;
    if (column === undefined) return toRow(cols, row) as T;
    if (!cols.includes(column)) throw fail(`Column not found: ${column}`);
    return toRow(cols, row)[column] as T;
  }

  async all<T = Row>(): Promise<D1Result<T>> {
    return toResult<T>(runCharged(this));
  }

  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
    const { rows, cols } = runCharged(this);
    const body = rows.map((r) => r.map(plainValue));
    return (options?.columnNames ? [cols, ...body] : body) as T[];
  }

  /** D1 documents run() as equivalent to all(). */
  async run<T = Row>(): Promise<D1Result<T>> {
    return this.all<T>();
  }
}

export class TestD1 {
  readonly #engine: Engine;

  constructor(options: D1Options = {}) {
    this.#engine = createEngine({
      filename: options.filename ?? ":memory:",
      maxBoundParameters: options.maxBoundParameters ?? 100,
      maxQueriesPerInvocation: options.maxQueriesPerInvocation ?? 50,
      maxStatementBytes: options.maxStatementBytes ?? 100_000,
    });
  }

  prepare(sql: string): D1PreparedStatement {
    return new D1PreparedStatement(this.#engine, sql, []);
  }

  /** One batch is one query against the limit and is all-or-nothing. */
  async batch<T = Row>(
    statements: D1PreparedStatement[],
  ): Promise<D1Result<T>[]> {
    // Real workerd D1 rejects an empty batch with this text (parity probe).
    if (statements.length === 0) throw fail("No SQL statements detected.");
    const items = statements.map((s) => {
      const own = internals.get(s);
      // Stricter than D1 on purpose: a foreign statement would run outside
      // this handle's transaction and break atomicity, so it is rejected.
      if (own?.engine !== this.#engine) {
        throw fail(
          "batch() statement was prepared on a different database handle",
        );
      }
      return own;
    });
    this.#engine.charge();
    return this.#engine.batch(items).map((r) => toResult<T>(r));
  }

  async exec(sql: string): Promise<{ count: number; duration: number }> {
    this.#engine.charge();
    return this.#engine.exec(sql);
  }

  /** Test helper, not part of D1: starts a new "Worker invocation". */
  resetInvocation(): void {
    this.#engine.reset();
  }

  /** Test helper, not part of D1: releases the backing file handle. */
  close(): void {
    this.#engine.close();
  }
}

export function createTestD1(options?: D1Options): TestD1 {
  return new TestD1(options);
}
