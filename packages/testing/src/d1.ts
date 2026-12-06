// Local stand-in for Cloudflare D1, built on node:sqlite, covering the surface
// drizzle-orm/d1 calls: prepare/bind/first/all/raw/run, batch and exec.
// It rejects what D1 rejects, so a test that passes here is not looser than
// production. Limits read from https://developers.cloudflare.com/d1/platform/limits/
// on 2026-12-06: 100 bound parameters per query, 100,000 bytes per SQL
// statement (also for each statement inside a batch), 50 queries per Worker
// invocation on Free (1000 on Paid), where one db.batch() call counts as ONE
// query. D1 has no interactive transactions; batch is the only atomic path.
import { DatabaseSync } from "node:sqlite";

export interface D1Options {
  /** Default 100. */
  maxBoundParameters?: number;
  /** Per invocation (see resetInvocation). Default 50 (Free); Paid is 1000. */
  maxQueriesPerInvocation?: number;
  /** Bytes of SQL text. Default 100000. */
  maxStatementBytes?: number;
  /** Default true. */
  foreignKeys?: boolean;
}

export interface D1Meta {
  served_by: string;
  duration: number;
  changes: number;
  last_row_id: number;
  changed_db: boolean;
  // node:sqlite exposes no sqlite3_stmt_status scan counters, so rows_read is
  // the number of rows the statement returned and rows_written is the number
  // of rows it changed (sqlite total_changes delta). Best effort: D1 also
  // counts rows scanned by the query plan, so real values can be higher.
  rows_read: number;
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

const fail = (message: string) => new Error(`D1_ERROR: ${message}`);
const TX_WORDS = new Set([
  "begin",
  "commit",
  "end",
  "rollback",
  "savepoint",
  "release",
]);

// Walks the SQL text, skipping comments and quoted text, and rejects any
// statement that starts with a transaction keyword. Returns the statement count.
function scan(sql: string): number {
  let count = 0;
  let atStart = true;
  let i = 0;
  while (i < sql.length) {
    const c = sql[i] as string;
    const d = sql[i + 1];
    if (c === "-" && d === "-") {
      const e = sql.indexOf("\n", i);
      i = e < 0 ? sql.length : e + 1;
    } else if (c === "/" && d === "*") {
      const e = sql.indexOf("*/", i + 2);
      i = e < 0 ? sql.length : e + 2;
    } else if (c === "'" || c === '"' || c === "`" || c === "[") {
      const close = c === "[" ? "]" : c;
      i++;
      while (i < sql.length) {
        if (sql[i] !== close) i++;
        else if (close !== "]" && sql[i + 1] === close) i += 2;
        else break;
      }
      i++;
      atStart = false;
    } else if (c === ";") {
      atStart = true;
      i++;
    } else if (/\s/.test(c)) {
      i++;
    } else {
      if (atStart) {
        count++;
        atStart = false;
        const word = /^[A-Za-z]+/.exec(sql.slice(i))?.[0]?.toLowerCase();
        if (word && TX_WORDS.has(word)) {
          throw fail(
            "interactive transactions are not supported by D1 (BEGIN, COMMIT, ROLLBACK, SAVEPOINT, RELEASE); use batch() for atomic writes",
          );
        }
      }
      i++;
    }
  }
  return count;
}

function toSql(value: unknown): SqlValue {
  if (value === undefined) {
    throw fail("Type 'undefined' not supported for value 'undefined'");
  }
  if (
    value === null ||
    typeof value === "number" ||
    typeof value === "string"
  ) {
    return value;
  }
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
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
  check(sql: string, values: readonly unknown[]): SqlValue[];
  execute(sql: string, params: SqlValue[]): Executed;
  atomic<T>(work: () => T): T;
  exec(sql: string): { count: number; duration: number };
}

function createEngine(o: Required<D1Options>): Engine {
  const db = new DatabaseSync(":memory:", {
    enableForeignKeyConstraints: o.foreignKeys,
  });
  db.exec(`PRAGMA foreign_keys = ${o.foreignKeys ? "ON" : "OFF"}`);
  const probe = db.prepare(
    "SELECT total_changes() AS c, last_insert_rowid() AS r",
  );
  const snapshot = () => probe.get() as { c: number; r: number };
  const tooLong = () =>
    fail(`SQL statement too long: over ${o.maxStatementBytes} bytes`);
  let queries = 0;
  return {
    reset() {
      queries = 0;
    },
    charge() {
      if (++queries > o.maxQueriesPerInvocation) {
        throw fail(
          `Too many API requests by single Worker invocation (limit ${o.maxQueriesPerInvocation})`,
        );
      }
    },
    check(sql, values) {
      if (Buffer.byteLength(sql) > o.maxStatementBytes) throw tooLong();
      scan(sql);
      if (values.length > o.maxBoundParameters) {
        throw fail(
          `too many bound parameters: ${values.length} (max ${o.maxBoundParameters} bound parameters per query)`,
        );
      }
      return values.map(toSql);
    },
    execute(sql, params) {
      const start = performance.now();
      const before = snapshot();
      const stmt = db.prepare(sql);
      const cols = stmt.columns().map((c) => c.name);
      stmt.setReturnArrays(true);
      let rows: unknown[][] = [];
      if (cols.length > 0) rows = stmt.all(...params) as unknown as unknown[][];
      else stmt.run(...params);
      const after = snapshot();
      const changes = after.c - before.c;
      const meta: D1Meta = {
        served_by: "guia-la-testing-d1",
        duration: performance.now() - start,
        changes,
        last_row_id: after.r,
        changed_db: changes > 0,
        rows_read: rows.length,
        rows_written: changes,
      };
      return { rows, cols, meta };
    },
    // The only place a transaction opens. It stays in this closure: exec()
    // and prepare() reject transaction text, so callers cannot reach it.
    atomic(work) {
      db.exec("BEGIN");
      try {
        const out = work();
        db.exec("COMMIT");
        return out;
      } catch (error) {
        if (db.isTransaction) db.exec("ROLLBACK");
        throw error;
      }
    },
    exec(sql) {
      if (Buffer.byteLength(sql) > o.maxStatementBytes) throw tooLong();
      const start = performance.now();
      const count = scan(sql);
      db.exec(sql);
      return { count, duration: performance.now() - start };
    },
  };
}

export class D1PreparedStatement {
  readonly #engine: Engine;
  readonly sql: string;
  readonly values: readonly unknown[];

  constructor(engine: Engine, sql: string, values: readonly unknown[]) {
    this.#engine = engine;
    this.sql = sql;
    this.values = values;
  }

  bind(...values: unknown[]): D1PreparedStatement {
    return new D1PreparedStatement(this.#engine, this.sql, values);
  }

  /** Validate and run without charging; batch() charges once for all. */
  execute(): Executed {
    return this.#engine.execute(
      this.sql,
      this.#engine.check(this.sql, this.values),
    );
  }

  #single(): Executed {
    this.#engine.charge();
    return this.execute();
  }

  async first<T = Row>(column?: string): Promise<T | null> {
    const { rows, cols } = this.#single();
    const row = rows[0];
    if (!row) return null;
    if (column === undefined) return toRow(cols, row) as T;
    if (!cols.includes(column)) throw fail(`Column not found: ${column}`);
    return toRow(cols, row)[column] as T;
  }

  async all<T = Row>(): Promise<D1Result<T>> {
    const { rows, cols, meta } = this.#single();
    return {
      success: true,
      results: rows.map((r) => toRow(cols, r) as T),
      meta,
    };
  }

  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
    const { rows, cols } = this.#single();
    const body = rows.map((r) => r.map(plainValue));
    return (options?.columnNames ? [cols, ...body] : body) as T[];
  }

  async run<T = Row>(): Promise<D1Result<T>> {
    return { success: true, results: [] as T[], meta: this.#single().meta };
  }
}

export class TestD1 {
  readonly #engine: Engine;

  constructor(options: D1Options = {}) {
    this.#engine = createEngine({
      maxBoundParameters: 100,
      maxQueriesPerInvocation: 50,
      maxStatementBytes: 100_000,
      foreignKeys: true,
      ...options,
    });
  }

  prepare(sql: string): D1PreparedStatement {
    return new D1PreparedStatement(this.#engine, sql, []);
  }

  /** One batch is one query against the limit and is all-or-nothing. */
  async batch<T = Row>(
    statements: D1PreparedStatement[],
  ): Promise<D1Result<T>[]> {
    this.#engine.charge();
    for (const s of statements) this.#engine.check(s.sql, s.values); // validate all first
    return this.#engine.atomic(() =>
      statements.map((s) => {
        const { rows, cols, meta } = s.execute();
        return {
          success: true as const,
          results: rows.map((r) => toRow(cols, r) as T),
          meta,
        };
      }),
    );
  }

  async exec(sql: string): Promise<{ count: number; duration: number }> {
    this.#engine.charge();
    return this.#engine.exec(sql);
  }

  /** Test helper, not part of D1: starts a new "Worker invocation". */
  resetInvocation(): void {
    this.#engine.reset();
  }
}

export function createTestD1(options?: D1Options): TestD1 {
  return new TestD1(options);
}
