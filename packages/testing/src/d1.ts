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
const NO_TX =
  "interactive transactions are not supported by D1 (BEGIN, COMMIT, ROLLBACK, SAVEPOINT, RELEASE); use batch() for atomic writes";
const FK_PRAGMA = /^pragma\s+(?:\w+\s*\.\s*)?foreign_keys\s*[=(]/i;

interface Scanned {
  /** Trimmed text of each statement. */
  statements: string[];
  /** Highest parameter index, as sqlite3_bind_parameter_count reports it. */
  slots: number;
}

// Walks the SQL text, skipping comments and quoted text. It rejects a
// statement that starts with a transaction keyword, or that writes PRAGMA
// foreign_keys (D1 keeps enforcement on). It splits statements on ";" except
// inside a CREATE TRIGGER body (BEGIN ... END, with CASE ... END nested), and
// counts parameter slots (?, ?N, :x, @x, $x).
function scan(sql: string): Scanned {
  const statements: string[] = [];
  const names = new Map<string, number>();
  let slots = 0;
  let start = -1;
  let first = "";
  let isTrigger = false;
  let inBody = false;
  let caseDepth = 0;
  const endStatement = (at: number) => {
    if (start >= 0) statements.push(sql.slice(start, at).trim());
    start = -1;
    first = "";
    isTrigger = false;
    inBody = false;
  };
  let i = 0;
  while (i < sql.length) {
    const c = sql[i] as string;
    const d = sql[i + 1];
    if (c === "-" && d === "-") {
      const e = sql.indexOf("\n", i);
      i = e < 0 ? sql.length : e + 1;
      continue;
    }
    if (c === "/" && d === "*") {
      const e = sql.indexOf("*/", i + 2);
      i = e < 0 ? sql.length : e + 2;
      continue;
    }
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (c === ";" && !inBody) {
      endStatement(i);
      i++;
      continue;
    }
    if (start < 0 && c !== ";") {
      start = i;
      const word = /^[A-Za-z]+/.exec(sql.slice(i))?.[0]?.toLowerCase() ?? "";
      if (TX_WORDS.has(word)) throw fail(NO_TX);
      if (word === "pragma" && FK_PRAGMA.test(sql.slice(i))) {
        throw fail(
          "PRAGMA foreign_keys cannot be changed: D1 always enforces foreign keys",
        );
      }
      first = word;
    }
    if (c === "'" || c === '"' || c === "`" || c === "[") {
      const close = c === "[" ? "]" : c;
      i++;
      while (i < sql.length) {
        if (sql[i] !== close) i++;
        else if (close !== "]" && sql[i + 1] === close) i += 2;
        else break;
      }
      i++;
    } else if (/[A-Za-z_]/.test(c)) {
      const word = /^[A-Za-z_][A-Za-z0-9_$]*/.exec(sql.slice(i))?.[0] as string;
      i += word.length;
      const w = word.toLowerCase();
      if (first === "create" && w === "trigger") isTrigger = true;
      else if (isTrigger && !inBody && w === "begin") inBody = true;
      else if (inBody && w === "case") caseDepth++;
      else if (inBody && w === "end") {
        if (caseDepth > 0) caseDepth--;
        else inBody = false;
      }
    } else if (/[0-9]/.test(c)) {
      i += /^[0-9][\w.]*/.exec(sql.slice(i))?.[0].length ?? 1;
    } else if (c === "?") {
      const digits = /^[0-9]+/.exec(sql.slice(i + 1))?.[0] ?? "";
      slots = digits ? Math.max(slots, Number(digits)) : slots + 1;
      i += 1 + digits.length;
    } else if (c === ":" || c === "@" || c === "$") {
      const name = /^[A-Za-z_][A-Za-z0-9_$]*/.exec(sql.slice(i + 1))?.[0];
      if (name) {
        if (!names.has(c + name)) names.set(c + name, ++slots);
        i += 1 + name.length;
      } else i++;
    } else i++;
  }
  endStatement(sql.length);
  return { statements, slots };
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
  query(sql: string, values: readonly unknown[]): Executed;
  batch(items: { sql: string; values: readonly unknown[] }[]): Executed[];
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

  // Validates one prepared statement and returns its sqlite bind values.
  const check = (sql: string, values: readonly unknown[]): SqlValue[] => {
    if (Buffer.byteLength(sql) > o.maxStatementBytes) throw tooLong();
    const { statements, slots } = scan(sql);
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
  };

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
    query: (sql, values) => execute(sql, check(sql, values)),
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
        return out;
      } catch (error) {
        if (db.isTransaction) db.exec("ROLLBACK");
        throw error;
      }
    },
    exec(sql) {
      const start = performance.now();
      const { statements } = scan(sql);
      if (statements.some((s) => Buffer.byteLength(s) > o.maxStatementBytes))
        throw tooLong();
      db.exec(sql);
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
    return new D1PreparedStatement(engine, sql, values);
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
    // Inferred D1 behaviour: an empty batch is an error.
    if (statements.length === 0)
      throw fail("batch() needs at least one statement");
    const items = statements.map((s) => {
      const own = internals.get(s);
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
}

export function createTestD1(options?: D1Options): TestD1 {
  return new TestD1(options);
}
