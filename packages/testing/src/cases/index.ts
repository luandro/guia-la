// Shared D1 case set. Plain async functions: no test-runner import, no
// relative import, and only erasable TypeScript syntax, so the root Vitest 5
// project (against the node:sqlite stand-in) and tools/d1-parity (against
// real workerd D1 through miniflare, run by node) execute the SAME code.
// A case takes a fresh, empty D1-shaped handle and throws when D1 behaves
// differently from what the case states.

import { splitStatements } from "../sql-split.ts";

/** The parity case splits migrations with the same function as packages/db. */
export { splitStatements as splitMigrationSql };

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

/** Asserted by both runners, so a case cannot be dropped silently. */
export const expectedD1CaseNames: string[] = [
  "a failing DDL batch leaves no tables",
  "batch rolls back atomically",
  "foreign keys are enforced",
  "bound-parameter arity mismatch is an error",
  "transaction text is rejected",
  "meta.changes is 0 for an update matching no rows",
  "run() equals all()",
  "an empty batch is rejected",
  "exec creates every statement written on one line",
  "generated migrations enforce tenancy and provenance",
];

export const d1Cases: D1Case[] = [
  {
    name: "a failing DDL batch leaves no tables",
    async run(db) {
      await rejects(
        () =>
          db.batch([
            db.prepare("CREATE TABLE a (x)"),
            db.prepare("CREATE TABLE b (x)"),
            db.prepare("CREATE TABLE a (y)"),
          ]),
        /already exists/i,
        "batch with a duplicate CREATE TABLE",
      );
      check(
        (await tables(db)).length === 0,
        "tables left behind: " + (await tables(db)).join(","),
      );
    },
  },
  {
    name: "batch rolls back atomically",
    async run(db) {
      await db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)");
      await db.prepare("INSERT INTO t (id, v) VALUES (1, 'a')").run();
      // Control: a batch of valid statements commits, so the failure below is
      // about the duplicate key and nothing else.
      try {
        await db.batch([
          db.prepare("INSERT INTO t (id, v) VALUES (2, 'b')"),
          db.prepare("INSERT INTO t (id, v) VALUES (3, 'c')"),
        ]);
      } catch (error) {
        throw new Error(
          "control batch of valid statements failed: " + String(error),
        );
      }
      check((await count(db, "t")) === 3, "control batch: three rows stored");
      await rejects(
        () =>
          db.batch([
            db.prepare("INSERT INTO t (id, v) VALUES (4, 'd')"),
            db.prepare("INSERT INTO t (id, v) VALUES (1, 'dup')"),
          ]),
        /UNIQUE constraint failed/i,
        "batch with a duplicate key",
      );
      check(
        (await db.prepare("SELECT v FROM t WHERE id = 1").first("v")) === "a",
        "the original row must survive the failed batch with its value",
      );
      check(
        (await count(db, "t")) === 3,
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
      // Control: the right number of values works, so the rejections below
      // are about arity and nothing else.
      await db
        .prepare("INSERT INTO t (a, b) VALUES (?, ?)")
        .bind("x", "y")
        .run();
      check((await count(db, "t")) === 1, "valid bind control: one row");
      await rejects(
        () => db.prepare("INSERT INTO t (a, b) VALUES (?, ?)").bind("x").run(),
        /parameter bindings|bound param/i,
        "two placeholders, one value",
      );
      await rejects(
        () =>
          db
            .prepare("INSERT INTO t (a, b) VALUES (?, ?)")
            .bind("x", "y", "z")
            .run(),
        /parameter bindings|bound param/i,
        "two placeholders, three values",
      );
      check((await count(db, "t")) === 1, "only the control row may be stored");
    },
  },
  {
    name: "transaction text is rejected",
    async run(db) {
      await db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY)");
      for (const text of [
        "BEGIN TRANSACTION",
        "BEGIN",
        "COMMIT",
        "ROLLBACK",
        "SAVEPOINT s1",
        "RELEASE s1",
      ]) {
        await rejects(
          () => db.prepare(text).run(),
          /transaction|SAVEPOINT/i,
          "prepare(" + text + ")",
        );
      }
      await rejects(
        () => db.exec("BEGIN; COMMIT;"),
        /transaction|SAVEPOINT/i,
        "exec(BEGIN; COMMIT)",
      );
      await rejects(
        () => db.exec("SAVEPOINT s1; RELEASE s1;"),
        /transaction|SAVEPOINT/i,
        "exec(SAVEPOINT s1; RELEASE s1)",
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
    name: "run() equals all()",
    // The stand-in defines run() as all(), so on it this case is close to
    // tautological. The parity run against workerd is the real check.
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
  {
    name: "an empty batch is rejected",
    async run(db) {
      await rejects(
        () => db.batch([]),
        /No SQL statements detected/i,
        "batch([])",
      );
    },
  },
  {
    name: "exec creates every statement written on one line",
    async run(db) {
      await db.exec("CREATE TABLE a (x); CREATE TABLE b (y);");
      check((await tables(db)).join(",") === "a,b", "tables after exec");
    },
  },
  {
    name: "generated migrations enforce tenancy and provenance",
    // Reads drizzle/*.sql and splits it with the shared splitter (the same
    // function packages/db uses); one prepared statement each in a batch, because
    // workerd exec() rejects multi-line statements.
    async run(db) {
      const fs = await import("node:fs/promises");
      const dir = new URL("../../../db/drizzle/", import.meta.url);
      const files = (await fs.readdir(dir)).filter((f) => f.endsWith(".sql"));
      files.sort();
      for (const f of files) {
        const text = await fs.readFile(new URL(f, dir), "utf8");
        // One batch per file, like applyMigrations: a single D1 query.
        await db.batch(splitStatements(text).map((s) => db.prepare(s)));
      }
      const ins = (sql: string) => db.prepare(sql).run();
      await ins(
        "INSERT INTO destinations (id, slug, name, default_locale, locales, time_zone) VALUES ('a', 'a', 'A', 'pt-BR', '[\"pt-BR\"]', 'America/Belem'), ('b', 'b', 'B', 'pt-BR', '[\"pt-BR\"]', 'America/Belem')",
      );
      await ins(
        "INSERT INTO categories (id, destination_id, label) VALUES ('beach', 'a', '{}'), ('beach', 'b', '{}')",
      );
      const place = (id: string, dest: string, slug: string, license: string) =>
        "INSERT INTO places (id, destination_id, slug, category_id, lat, lng, content, source, source_url, checked_at, license) VALUES ('" +
        id +
        "', '" +
        dest +
        "', '" +
        slug +
        "', 'beach', 0, 0, '{}', 's', 'https://u.invalid', 1, " +
        license +
        ")";
      await ins(place("p1", "a", "x", "'CC0'"));
      await ins(place("p2", "b", "x", "'CC0'"));
      await rejects(
        () => ins(place("p3", "a", "x", "'CC0'")),
        /UNIQUE/i,
        "duplicate slug in one destination",
      );
      await rejects(
        () => ins(place("p4", "a", "y", "NULL")),
        /NOT NULL/i,
        "place without license",
      );
      await rejects(
        () =>
          ins(
            "INSERT INTO media (id, destination_id, place_id, storage_key, attribution, rights_note, alt, source, source_url, checked_at, license) VALUES ('m', 'b', 'p1', 'k', 'a', 'n', '{}', 's', 'https://u.invalid', 1, 'CC0')",
          ),
        /FOREIGN KEY/i,
        "media pointing at another destination's place",
      );
      check((await count(db, "places")) === 2, "only the two valid places");
      const prov = "'s', 'https://u.invalid', 1, 'CC0'";
      await rejects(
        () =>
          ins(
            "INSERT INTO boat_schedules (id, destination_id, route_from, route_to, operator, days_of_week, departures, valid_from, valid_until, source, source_url, checked_at, license) VALUES ('bs', 'a', 'A', 'B', 'O', 31, '[\"07:30\"]', '2026-12-20', '2026-01-05', " +
              prov +
              ")",
          ),
        /CHECK/i,
        "boat schedule ending before it starts",
      );
      await rejects(
        () =>
          ins(
            "INSERT INTO local_services (id, destination_id, slug, place_id, content, contact_consent, publish_contact, status, source, source_url, checked_at, license) VALUES ('ls', 'a', 's', 'p1', '{}', 0, 1, 'published', " +
              prov +
              ")",
          ),
        /CHECK/i,
        "contact shown without consent",
      );
      await ins(
        "INSERT INTO local_services (id, destination_id, slug, place_id, content, contact_consent, publish_contact, status, source, source_url, checked_at, license) VALUES ('ls2', 'a', 's2', 'p1', '{}', 1, 0, 'published', " +
          prov +
          ")",
      );
    },
  },
];

// Cases that need no database handle. Each is a self-contained function (no
// closure, no import) so the parity runner can also run it inside workerd and
// compare against the Node run.
export const runtimeCases: { name: string; run(): Promise<void> }[] = [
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
      const day = get("year") + "-" + get("month") + "-" + get("day");
      if (day !== "2025-12-31") throw new Error("local day was " + day);
      if (get("hour") + ":" + get("minute") !== "21:30")
        throw new Error("local time wrong");
    },
  },
  {
    name: "boats: local wall time to UTC instant and local weekday in America/Belem",
    async run() {
      const fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Belem",
        hourCycle: "h23",
        weekday: "long",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
      const read = (instant: Date) => {
        const g: Record<string, string> = {};
        for (const p of fmt.formatToParts(instant)) g[p.type] = p.value;
        return g;
      };
      // 21:30 local on 31 Dec is 00:30Z on 1 Jan (the schedule crossing).
      const crossing = read(new Date("2027-01-01T00:30:00Z"));
      if (
        crossing.year + "-" + crossing.month + "-" + crossing.day !==
        "2026-12-31"
      )
        throw new Error("crossing day was " + JSON.stringify(crossing));
      if (crossing.hour + ":" + crossing.minute !== "21:30")
        throw new Error("crossing time was " + JSON.stringify(crossing));
      // 02:30Z on a UTC Monday is still Sunday 23:30 locally.
      const late = read(new Date("2026-12-07T02:30:00Z"));
      if (late.weekday !== "Sunday" || late.day !== "06" || late.hour !== "23")
        throw new Error("02:30Z local was " + JSON.stringify(late));
    },
  },
];

export interface D1Divergence {
  name: string;
  /** A short, stable description of what this engine did. */
  observe(db: D1Like): Promise<string>;
  /** Observed on the node:sqlite stand-in. */
  standIn: string;
  /** Observed on workerd D1 (miniflare 4.20260730.0, 2026-12-06). */
  workerd: string;
}

async function tables(db: D1Like): Promise<string[]> {
  const r = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' " +
        "AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' " +
        "AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY name",
    )
    .all();
  return (r.results as { name: string }[]).map((x) => x.name);
}

/** "rejected" only for the expected error; any other error propagates. */
async function outcome(
  work: () => Promise<string>,
  expected: RegExp,
): Promise<string> {
  try {
    return await work();
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    const cause =
      error instanceof Error && error.cause instanceof Error
        ? error.cause.message
        : "";
    if (expected.test(text) || expected.test(cause)) return "rejected";
    throw error;
  }
}

// Documented differences, recorded in tools/d1-parity/DIFFERENCES.md. Both
// runners assert their own column, so the record cannot go stale unnoticed.
export const d1Divergences: D1Divergence[] = [
  {
    name: "exec count for two statements on one line",
    async observe(db) {
      const r = (await db.exec("CREATE TABLE a (x); CREATE TABLE b (y);")) as {
        count: number;
      };
      return "count=" + r.count + ";tables=" + (await tables(db)).join(",");
    },
    standIn: "count=2;tables=a,b",
    workerd: "count=1;tables=a,b",
  },
  {
    name: "exec of one statement spanning lines",
    async observe(db) {
      const result = await outcome(async () => {
        const r = (await db.exec(
          "CREATE TABLE c (\n  x INTEGER,\n  y TEXT\n)",
        )) as { count: number };
        return "count=" + r.count;
      }, /incomplete input/i);
      // Schema state is read separately, after a rejection too.
      return result + ";tables=" + (await tables(db)).join(",");
    },
    standIn: "count=1;tables=c",
    workerd: "rejected;tables=",
  },
  {
    name: "PRAGMA foreign_keys=OFF",
    async observe(db) {
      await db.exec(
        "CREATE TABLE p (id INTEGER PRIMARY KEY);" +
          "CREATE TABLE q (pid INTEGER REFERENCES p(id));",
      );
      const pragma = await outcome(async () => {
        await db.prepare("PRAGMA foreign_keys=OFF").run();
        return "accepted";
      }, /PRAGMA/i);
      const orphan = await outcome(async () => {
        await db.prepare("INSERT INTO q (pid) VALUES (9)").run();
        return "not enforced";
      }, /FOREIGN KEY/i);
      // A valid child must still insert: enforcement did not break writes.
      await db.prepare("INSERT INTO p (id) VALUES (1)").run();
      await db.prepare("INSERT INTO q (pid) VALUES (1)").run();
      return (
        pragma +
        ";" +
        (orphan === "rejected" ? "enforced" : orphan) +
        ";valid=ok"
      );
    },
    standIn: "rejected;enforced;valid=ok",
    workerd: "accepted;enforced;valid=ok",
  },
];
