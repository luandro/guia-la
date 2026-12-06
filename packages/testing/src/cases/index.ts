// Shared D1 case set. Plain async functions: no test-runner import, no
// relative import, and only erasable TypeScript syntax, so the root Vitest 5
// project (against the node:sqlite stand-in) and tools/d1-parity (against
// real workerd D1 through miniflare, run by node) execute the SAME code.
// A case takes a fresh, empty D1-shaped handle and throws when D1 behaves
// differently from what the case states.

export interface D1MetaLike {
  changes: number;
  rows_read: number;
}

export interface D1StatementLike {
  bind(...values: unknown[]): D1StatementLike;
  first(column?: string): Promise<unknown>;
  all(): Promise<{ results: unknown[]; meta: D1MetaLike }>;
  run(): Promise<{ results: unknown[]; meta: D1MetaLike }>;
}

export interface D1Like {
  prepare(sql: string): D1StatementLike;
  batch(statements: D1StatementLike[]): Promise<unknown[]>;
  exec(sql: string): Promise<unknown>;
}

export interface D1Case {
  name: string;
  run(db: D1Like): Promise<void>;
}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function rejects(
  work: () => Promise<unknown>,
  pattern: RegExp,
  what: string,
): Promise<void> {
  try {
    await work();
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    const cause =
      error instanceof Error && error.cause instanceof Error
        ? error.cause.message
        : "";
    check(
      pattern.test(text) || pattern.test(cause),
      what + ": rejected with an unexpected message: " + text + " " + cause,
    );
    return;
  }
  throw new Error(what + ": expected a rejection, but it succeeded");
}

async function count(db: D1Like, table: string): Promise<number> {
  const row = (await db
    .prepare("SELECT COUNT(*) AS n FROM " + table)
    .first()) as { n: number };
  return row.n;
}

export const d1Cases: D1Case[] = [
  {
    name: "batch rolls back atomically",
    async run(db) {
      await db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)");
      await db.prepare("INSERT INTO t (id, v) VALUES (1, 'a')").run();
      await rejects(
        () =>
          db.batch([
            db.prepare("INSERT INTO t (id, v) VALUES (2, 'b')"),
            db.prepare("INSERT INTO t (id, v) VALUES (1, 'dup')"),
          ]),
        /UNIQUE|constraint/i,
        "batch with a duplicate key",
      );
      check(
        (await count(db, "t")) === 1,
        "the first statement of a failed batch must be rolled back",
      );
    },
  },
  {
    name: "foreign keys are enforced",
    async run(db) {
      await db.exec(
        "CREATE TABLE parent (id INTEGER PRIMARY KEY);" +
          "CREATE TABLE child (id INTEGER PRIMARY KEY, parent_id INTEGER NOT NULL REFERENCES parent(id));",
      );
      await rejects(
        () =>
          db.prepare("INSERT INTO child (id, parent_id) VALUES (1, 99)").run(),
        /FOREIGN KEY/i,
        "child row with no parent",
      );
      check((await count(db, "child")) === 0, "no child row may be stored");
    },
  },
  {
    name: "bound-parameter arity mismatch is an error",
    async run(db) {
      await db.exec("CREATE TABLE t (a TEXT, b TEXT)");
      await rejects(
        () => db.prepare("INSERT INTO t (a, b) VALUES (?, ?)").bind("x").run(),
        /./,
        "two placeholders, one value",
      );
      await rejects(
        () =>
          db
            .prepare("INSERT INTO t (a, b) VALUES (?, ?)")
            .bind("x", "y", "z")
            .run(),
        /./,
        "two placeholders, three values",
      );
      check((await count(db, "t")) === 0, "no row may be stored");
    },
  },
  {
    name: "transaction text is rejected",
    async run(db) {
      await db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY)");
      for (const text of ["BEGIN TRANSACTION", "BEGIN", "COMMIT", "ROLLBACK"]) {
        await rejects(
          () => db.prepare(text).run(),
          /./,
          "prepare(" + text + ")",
        );
      }
      await rejects(
        () => db.exec("BEGIN; COMMIT;"),
        /./,
        "exec(BEGIN; COMMIT)",
      );
    },
  },
  {
    name: "meta.changes is 0 for an update matching no rows",
    async run(db) {
      await db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)");
      await db.prepare("INSERT INTO t (id, v) VALUES (1, 'a')").run();
      const miss = await db
        .prepare("UPDATE t SET v = 'z' WHERE id = ?")
        .bind(999)
        .run();
      check(
        miss.meta.changes === 0,
        "changes for a miss: " + miss.meta.changes,
      );
      const hit = await db
        .prepare("UPDATE t SET v = 'z' WHERE id = ?")
        .bind(1)
        .run();
      check(hit.meta.changes === 1, "changes for a hit: " + hit.meta.changes);
    },
  },
  {
    name: "21:30 on 31 Dec in America/Belem is that local day",
    async run() {
      // 21:30 at UTC-3 is 00:30 UTC on 1 Jan: the UTC date is the wrong day.
      const instant = new Date("2026-01-01T00:30:00Z");
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Belem",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(instant);
      const get = (type: string) => parts.find((p) => p.type === type)?.value;
      check(
        get("year") + "-" + get("month") + "-" + get("day") === "2025-12-31",
        "local day was " + get("year") + "-" + get("month") + "-" + get("day"),
      );
      check(get("hour") + ":" + get("minute") === "21:30", "local time wrong");
    },
  },
  {
    name: "run() equals all()",
    async run(db) {
      await db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)");
      await db.prepare("INSERT INTO t (id, v) VALUES (1, 'a'), (2, 'b')").run();
      const a = await db.prepare("SELECT id, v FROM t ORDER BY id").all();
      const r = await db.prepare("SELECT id, v FROM t ORDER BY id").run();
      check(
        JSON.stringify(a.results) === JSON.stringify(r.results),
        "run() and all() results differ",
      );
      check(a.results.length === 2, "expected two rows");
      check(
        a.meta.changes === r.meta.changes &&
          a.meta.rows_read === r.meta.rows_read,
        "run() and all() meta differ",
      );
    },
  },
];
