// 07-12: the metered handle and the isolate ledger, unit by unit. The stand-in
// D1 is the real one (packages/testing), so meta is what a query really
// reports: rows_read is a lower bound there, exact values are asserted only
// for queries and requests.
import { createTestD1 } from "@guia-la/testing/d1";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";

import {
  RequestMeter,
  createCostLedger,
  flushMeter,
  metered,
  projectionNames,
  projectionWidth,
  readCost,
  readCostSince,
  utcDay,
} from "./cost";
import type { CostLedger } from "./cost";
import type { D1Like } from "./d1";

interface Result<T = unknown> {
  results: T[];
  meta: { rows_read: number; rows_written: number };
}
interface Stmt {
  bind(...values: unknown[]): Stmt;
  all<T = unknown>(): Promise<Result<T>>;
  run<T = unknown>(): Promise<Result<T>>;
  raw(opts?: { columnNames?: boolean }): Promise<unknown[]>;
  first<T = unknown>(column?: string): Promise<T | null>;
}
const stmt = (db: D1Like, sql: string) => db.prepare(sql) as unknown as Stmt;

/**
 * A D1Like that answers fixed object rows. The named bind parameters in the
 * regression below are not something the D1 stand-in executes (D1 binds
 * positionally), so the execution is stubbed and the projection guard is what
 * is under test.
 */
function rowD1(rows: Record<string, unknown>[]): D1Like {
  const prepared = {
    bind: () => prepared,
    all: async () => ({
      results: rows,
      meta: { rows_read: rows.length, rows_written: 0 },
    }),
    run: async () => ({ results: [], meta: { rows_read: 0, rows_written: 0 } }),
    raw: async () => [],
    first: async () => rows[0] ?? null,
  };
  return {
    prepare: () => prepared,
    batch: async () => [],
  } as unknown as D1Like;
}

const AT = new Date("2026-12-06T12:00:00.000Z");
let d1: ReturnType<typeof createTestD1>;
let meter: RequestMeter;
let db: D1Like;

beforeEach(() => {
  d1 = createTestD1();
  meter = new RequestMeter();
  db = metered(d1, "d-a", meter);
});

/** Flushes into a fresh ledger and reads the one day back for d-a. */
function flushed(route = "GET /v1/x", at = AT, owner = "d-a") {
  const ledger = createCostLedger();
  flushMeter(ledger, meter, route, at, at);
  return {
    ledger,
    rows: readCost(ledger, owner, { from: utcDay(at), to: utcDay(at) }),
  };
}

describe("the metered handle", () => {
  it("counts all() as one query with the stand-in's meta", async () => {
    const res = await stmt(db, "SELECT 1 AS n").all();
    expect(res.results).toEqual([{ n: 1 }]);
    const [row] = flushed().rows;
    expect(row).toMatchObject({ requests: 1, queries: 1 });
    expect(row!.rowsRead).toBeGreaterThanOrEqual(1);
    expect(row!.rowsWritten).toBe(0);
  });

  it("counts run() as one query and its written rows", async () => {
    await stmt(db, "CREATE TABLE t (x INTEGER)").run();
    const res = await stmt(db, "INSERT INTO t VALUES (1)").run();
    expect(res.results).toEqual([]);
    const [row] = flushed().rows;
    expect(row).toMatchObject({ requests: 1, queries: 2, rowsRead: 0 });
    expect(row!.rowsWritten).toBeGreaterThanOrEqual(1);
  });

  it("answers raw() through all(), keeping column order", async () => {
    await stmt(db, "CREATE TABLE t (a TEXT, b INTEGER)").run();
    await stmt(db, "INSERT INTO t VALUES ('x', 7)").run();
    const rows = await stmt(db, 'SELECT "b", "a" FROM t').raw();
    // Positional, in the select's order, not the table's.
    expect(rows).toEqual([[7, "x"]]);
    const [row] = flushed().rows;
    expect(row!.queries).toBe(3);
    // D1's raw() carries no metadata: the meter answers it through all(), so
    // the read is counted.
    expect(row!.rowsRead).toBeGreaterThanOrEqual(1);
  });

  it("refuses raw({ columnNames }) instead of dropping the names", async () => {
    await expect(
      stmt(db, "SELECT 1 AS n").raw({ columnNames: true }),
    ).rejects.toThrow(RangeError);
  });

  it("counts a batch as ONE query and sums every statement's meta", async () => {
    await stmt(db, "CREATE TABLE t (x INTEGER)").run();
    const results = await db.batch([
      stmt(db, "INSERT INTO t VALUES (1)"),
      stmt(db, "INSERT INTO t VALUES (2)"),
    ] as never[]);
    expect(results).toHaveLength(2);
    const [row] = flushed().rows;
    expect(row).toMatchObject({ requests: 1, queries: 2, rowsRead: 0 });
    expect(row!.rowsWritten).toBeGreaterThanOrEqual(2);
  });

  it("refuses a batch statement it did not prepare", async () => {
    await expect(db.batch([d1.prepare("SELECT 1")] as never[])).rejects.toThrow(
      TypeError,
    );
  });

  it("two meters over one binding do not accept each other's statements", async () => {
    // Ownership is per metered handle, not per module: B's statement in A's
    // batch would run B's SQL charged to A.
    const other = metered(d1, "d-b", new RequestMeter());
    await expect(
      db.batch([other.prepare("SELECT 1")] as never[]),
    ).rejects.toThrow(TypeError);
  });

  it("refuses duplicate output names before the statement runs", async () => {
    let ran = 0;
    const stub = {
      prepare: () => ({
        bind() {
          return this;
        },
        all: async () => {
          ran++;
          return { results: [{ id: 1 }], meta: {} };
        },
        run: async () => ({ results: [] }),
        raw: async () => [],
        first: async () => null,
      }),
      batch: async () => [],
    } as unknown as D1Like;
    // all() rows are objects: two id columns collapse to one key, so the
    // positional mapping would answer one value where raw() answers two.
    await expect(
      stmt(
        metered(stub, "d-a", new RequestMeter()),
        'SELECT "t"."id", "u"."id" FROM t, u',
      ).raw(),
    ).rejects.toThrow(/duplicate/);
    expect(ran).toBe(0); // refused statically: the statement never ran
    // A write is refused by name before its projection is even read.
    await expect(
      stmt(
        metered(stub, "d-a", new RequestMeter()),
        'INSERT INTO t ("id") VALUES (1) RETURNING "id", "id"',
      ).raw(),
    ).rejects.toThrow(/writes go through batch/);
    expect(ran).toBe(0);
  });

  it("still refuses a row that lost a column at runtime, as a second line", async () => {
    // The static names are distinct, but this D1 answered a collapsed row.
    const collapsed = metered(rowD1([{ x: 1 }]), "d-a", new RequestMeter());
    await expect(
      stmt(collapsed, 'SELECT "a" AS "x", "b" AS "y" FROM t').raw(),
    ).rejects.toThrow(/lost a column/);
  });

  it("refuses case-variant output names before the statement runs", async () => {
    await stmt(db, 'CREATE TABLE "t" ("id" INTEGER, "x" INTEGER)').run();
    await stmt(db, 'INSERT INTO "t" VALUES (1, 1)').run();
    // SQLite names an unaliased column by its declared name, whatever the
    // case of the quoted reference: both of these are one key, id.
    await expect(stmt(db, 'SELECT "id", "ID" FROM "t"').raw()).rejects.toThrow(
      /duplicate output name/,
    );
    await expect(
      stmt(db, 'UPDATE "t" SET "x" = 99 RETURNING "id", "ID"').raw(),
    ).rejects.toThrow(/writes go through batch/);
    // The update was refused before it ran, not after it committed.
    expect(await stmt(db, 'SELECT "id", "x" FROM "t"').raw()).toEqual([[1, 1]]);
  });

  it("refuses an unaliased rowid by name before the statement runs", async () => {
    await stmt(
      db,
      'CREATE TABLE "t" ("id" INTEGER PRIMARY KEY, "name" TEXT, "x" TEXT)',
    ).run();
    await stmt(db, `INSERT INTO "t" VALUES (5, 'n', 'X')`).run();
    // SQLite names an unaliased rowid, oid or _rowid_ after the INTEGER
    // PRIMARY KEY column, whatever text was written: the guard cannot see the
    // schema, so it refuses the reference by name instead of guessing.
    for (const sql of [
      'SELECT "rowid", "id" FROM "t"',
      'SELECT "_rowid_", "id" FROM "t"',
      'SELECT "ROWID", "id" FROM "t"',
      'SELECT "t"."rowid", "t"."id" FROM "t"',
      'SELECT "oid", "name" AS "id" FROM "t"',
    ]) {
      await expect(stmt(db, sql).raw()).rejects.toThrow(/rowid/);
    }
    // A write with RETURNING is refused before it runs: the row is unchanged.
    await expect(
      stmt(db, `UPDATE "t" SET "x" = 'Y' RETURNING "rowid", "id"`).raw(),
    ).rejects.toThrow(/writes go through batch/);
    expect(await stmt(db, 'SELECT "x" FROM "t"').raw()).toEqual([["X"]]);
    // An explicit alias is the output name, so these are accepted and return
    // the right row: the alias hides the resolved rowid name.
    expect(
      await stmt(db, 'SELECT "rowid" AS "r", "id" FROM "t"').raw(),
    ).toEqual([[5, 5]]);
    expect(await stmt(db, 'SELECT "id" AS "rowid" FROM "t"').raw()).toEqual([
      [5],
    ]);
  });

  it("refuses rowid when the INTEGER PRIMARY KEY has a numeric name", async () => {
    await stmt(
      db,
      'CREATE TABLE "z" ("0" INTEGER PRIMARY KEY, "b" TEXT)',
    ).run();
    await stmt(db, `INSERT INTO "z" VALUES (9, 'q')`).run();
    // SQLite names this rowid "0": an accepted projection would answer the
    // columns in the wrong order (Object.values puts "0" first), so the
    // reference is refused by name.
    await expect(
      stmt(db, 'SELECT "b", "rowid" FROM "z"').raw(),
    ).rejects.toThrow(/rowid/);
    expect(await stmt(db, 'SELECT "b", "rowid" AS "r" FROM "z"').raw()).toEqual(
      [["q", 9]],
    );
  });

  it("refuses array-index output names that Object.values would reorder", () => {
    // JS enumerates integer-like keys first, in numeric order, whatever the
    // projection order: SELECT "name" AS "b", "id" AS "1" would come back as
    // [id, name].
    expect(() =>
      projectionWidth('SELECT "name" AS "b", "id" AS "1" FROM t'),
    ).toThrow(/array index/);
    expect(() =>
      projectionWidth('SELECT "x" AS "1", "id" AS "0" FROM t'),
    ).toThrow(/array index/);
    // The canonical-index rule, at its edges: leading zeroes and 2^32-1 are
    // ordinary names, 2^32-2 is the largest index.
    expect(projectionWidth('SELECT "a" AS "01" FROM t')).toBe(1);
    expect(projectionWidth('SELECT "a" AS "4294967295" FROM t')).toBe(1);
    expect(() => projectionWidth('SELECT "a" AS "4294967294" FROM t')).toThrow(
      /array index/,
    );
  });

  it("refuses an output name that begins with a double quote", () => {
    // D1 keeps SQLite's double-quoted-string fallback (DQS): a double-quoted
    // name that matches no column is a string literal whose output name is
    // the text as written, quotes included. A quoted-looking alias, or a
    // column declared with quotes in its name, can then collapse with it
    // after the statement ran. Any output name that begins with " is refused.
    expect(() =>
      projectionWidth('SELECT "nosuch", "id" AS """nosuch""" FROM t'),
    ).toThrow(/double quote/);
    expect(() => projectionWidth('SELECT """q""", "q" FROM t')).toThrow(
      /double quote/,
    );
    // An escaped quote inside a name is fine: the name does not begin with one.
    expect(projectionWidth('SELECT "id" AS "say ""hi""" FROM t')).toBe(1);
  });

  it("refuses comments in the projection, not after it", async () => {
    await expect(stmt(db, 'SELECT "id" /* , */ FROM t').raw()).rejects.toThrow(
      /comment/,
    );
    await expect(stmt(db, 'SELECT "id" -- ,\nFROM t').raw()).rejects.toThrow(
      /comment/,
    );
    await stmt(db, "CREATE TABLE ct (id INTEGER)").run();
    await stmt(db, "INSERT INTO ct VALUES (1)").run();
    // After FROM the statement is free text: a comment there is no column.
    expect(await stmt(db, 'SELECT "id" FROM ct /* , */').raw()).toEqual([[1]]);
  });

  it("refuses a NUL byte before tokenizing, so a hidden RETURNING cannot run", async () => {
    await stmt(db, 'CREATE TABLE "t" ("id" INTEGER, "x" INTEGER)').run();
    await stmt(db, 'INSERT INTO "t" VALUES (1, 1)').run();
    // SQLite stops reading at the NUL: it sees only the UPDATE and runs it,
    // while a tokenizer that reads past the NUL still finds the RETURNING.
    const sql = 'UPDATE "t" SET "x" = 99 /* \u0000 */ RETURNING "id"';
    await expect(stmt(db, sql).raw()).rejects.toThrow(/NUL/);
    expect(await stmt(db, 'SELECT "x" FROM "t"').raw()).toEqual([[1]]);
  });

  it("refuses ill-formed UTF-16 before tokenizing", async () => {
    await stmt(db, 'CREATE TABLE "t" ("id" INTEGER, "x" INTEGER)').run();
    await stmt(db, 'INSERT INTO "t" VALUES (1, 1)').run();
    // SQLite takes UTF-8, so a lone surrogate arrives as U+FFFD: both aliases
    // collapse to one column name and the write would commit before the
    // runtime check. The SQL text is refused whole, before tokenizing.
    const sql =
      'UPDATE "t" SET "x" = 99 RETURNING "id" AS "\uD800", "x" AS "\uDC00"';
    await expect(stmt(db, sql).raw()).rejects.toThrow(/surrogate/);
    expect(await stmt(db, 'SELECT "x" FROM "t"').raw()).toEqual([[1]]);
    // A well-formed pair is one name, not two lone halves: accepted.
    expect(await stmt(db, 'SELECT "id" AS "😀" FROM "t"').raw()).toEqual([[1]]);
  });

  it("refuses an unsupported projection form by name", async () => {
    await expect(
      stmt(db, "WITH x AS (SELECT 1 AS id) SELECT id FROM x").raw(),
    ).rejects.toThrow(/WITH/);
    await expect(
      stmt(db, "SELECT [id] FROM (SELECT 1 AS id)").raw(),
    ).rejects.toThrow(/bracket/);
    await expect(stmt(db, "SELECT `id` FROM t").raw()).rejects.toThrow(
      /backtick/,
    );
  });

  it.each([
    "SELECT * FROM w",
    "SELECT DISTINCT * FROM w JOIN u",
    "SELECT w.* FROM w",
    "SELECT w . * FROM w",
    'SELECT "w".* FROM w',
  ])("refuses a wildcard projection: %s", async (sql) => {
    await stmt(db, "CREATE TABLE w (id INTEGER)").run();
    await stmt(db, "CREATE TABLE u (id INTEGER)").run();
    await expect(stmt(db, sql).raw()).rejects.toThrow(/wildcard/);
  });

  it("refuses ALL: only DISTINCT is in the grammar", async () => {
    await expect(stmt(db, "SELECT ALL * FROM w").raw()).rejects.toThrow(
      /bare word/,
    );
  });

  it("reads every form of the closed grammar", () => {
    expect(projectionWidth('SELECT "a" FROM t')).toBe(1);
    expect(projectionWidth('SELECT "a", "b" FROM t')).toBe(2);
    expect(projectionWidth('SELECT "t"."a" FROM t')).toBe(1);
    expect(projectionWidth('SELECT "t"."a" AS "x" FROM t')).toBe(1);
    expect(projectionWidth('SELECT "a" AS "x" FROM t')).toBe(1);
    expect(projectionWidth('SELECT ("a" + 1) AS "x" FROM t')).toBe(1);
    expect(
      projectionWidth('SELECT (coalesce(NULL, 1)) AS "x", "a" FROM t'),
    ).toBe(2);
    expect(projectionWidth('SELECT (0 + :from) AS "x" FROM t')).toBe(1);
    expect(projectionWidth('SELECT DISTINCT "a" FROM t')).toBe(1);
  });

  it("refuses every write statement by name, before it runs", async () => {
    await stmt(db, 'CREATE TABLE "w" ("id" INTEGER, "x" TEXT)').run();
    await stmt(db, `INSERT INTO "w" VALUES (1, 'X')`).run();
    // raw() is a read path: every write goes through batch(), the one atomic
    // path that keeps D1's own statement results. A write is refused by name
    // before its projection is read or its SQL runs, so no guard mistake can
    // let a write commit first.
    for (const sql of [
      'INSERT INTO "w" ("id") VALUES (2)',
      'INSERT INTO "w" ("id") VALUES (2) RETURNING "id"',
      'INSERT OR REPLACE INTO "w" ("id") VALUES (1)',
      `UPDATE "w" SET "x" = 'Y'`,
      `UPDATE "w" SET "x" = 'Y' RETURNING "id", *`,
      'DELETE FROM "w"',
      'DELETE FROM "w" RETURNING "id";',
      'REPLACE INTO "w" ("id") VALUES (1)',
      'REPLACE INTO "w" ("id") VALUES (3) RETURNING "id"',
    ]) {
      await expect(stmt(db, sql).raw()).rejects.toThrow(
        /writes go through batch/,
      );
    }
    // None of them ran: the table is exactly the row inserted above.
    expect(await stmt(db, 'SELECT "id", "x" FROM "w"').raw()).toEqual([
      [1, "X"],
    ]);
  });

  it("does not read the statement after FROM", () => {
    expect(
      projectionWidth(
        'SELECT "a" FROM t WHERE "x" IN (SELECT "y" FROM u ORDER BY 1) GROUP BY 1 HAVING 1 WINDOW w AS (ORDER BY 1) LIMIT 1 OFFSET 1',
      ),
    ).toBe(1);
    expect(projectionWidth('SELECT "a" FROM t;')).toBe(1);
    expect(projectionWidth('SELECT "a" FROM t /* anything ) */')).toBe(1);
  });

  it("refuses IS [NOT] DISTINCT FROM in every projection position", () => {
    for (const form of [
      "1 IS DISTINCT FROM 2",
      "1 IS NOT DISTINCT FROM 2",
      '"a" IS DISTINCT FROM "b"',
      '"a" IS NOT DISTINCT FROM "b"',
    ]) {
      for (const sql of [
        `SELECT ${form}`,
        `SELECT ${form}, "x" FROM t`,
        `SELECT "x", ${form} FROM t`,
        `SELECT "x", ${form} AS "y" FROM t`,
        `SELECT "x" AS "id", ${form} AS "x", "y" AS "id" FROM t`,
      ]) {
        expect(() => projectionWidth(sql)).toThrow(/^raw\(\)/);
      }
      // After FROM it is the statement, not the projection.
      expect(projectionWidth(`SELECT "x" FROM t WHERE ${form}`)).toBe(1);
    }
  });

  it("refuses a wildcard in RETURNING with or without ';'", () => {
    for (const tail of [
      "*",
      "*;",
      '"id", *',
      '"id", *;',
      '"id" AS "x", *;',
      '"t".*;',
    ]) {
      expect(() =>
        projectionWidth(`INSERT INTO t ("id") VALUES (1) RETURNING ${tail}`),
      ).toThrow(/writes go through batch/);
    }
  });

  it.each([
    ["a literal", "SELECT 1 FROM t", /literal/],
    ["a bare word", "SELECT id FROM t", /bare word/],
    ["a bind parameter", "SELECT :x FROM t", /bind parameter/],
    ["an operator outside parentheses", 'SELECT "a" + 1 FROM t', /operator/],
    ["a wildcard", 'SELECT "a", * FROM t', /wildcard/],
    ["an implicit alias", 'SELECT "a" "x" FROM t', /without AS/],
    ["a non-quoted alias", 'SELECT "a" AS x FROM t', /alias/],
    ["a parenthesized item without an alias", "SELECT (1) FROM t", /parenthes/],
    ["no FROM", 'SELECT "a"', /FROM/],
    ["an empty item", 'SELECT "a", FROM t', /empty/],
    [
      "a compound SELECT",
      'SELECT "a" FROM t UNION SELECT "b" FROM u',
      /compound/,
    ],
    ["a WITH query", 'WITH x AS (SELECT 1) SELECT "a" FROM x', /WITH/],
    ["a bracket identifier", "SELECT [a] FROM t", /bracket/],
    ["a backtick identifier", "SELECT `a` FROM t", /backtick/],
    ["a comment in the projection", 'SELECT "a" /* x */ FROM t', /comment/],
  ])("refuses %s by name", (_name, sql, why) => {
    expect(() => projectionWidth(sql)).toThrow(/^raw\(\)/);
    expect(() => projectionWidth(sql)).toThrow(why);
  });

  it("the projection guard's error is not a RangeError", async () => {
    await stmt(db, "CREATE TABLE c1 (id INTEGER)").run();
    await stmt(db, "CREATE TABLE c2 (id INTEGER)").run();
    await stmt(db, "INSERT INTO c1 VALUES (1)").run();
    await stmt(db, "INSERT INTO c2 VALUES (2)").run();
    const duplicate = await stmt(db, 'SELECT "c1"."id", "c2"."id" FROM c1, c2')
      .raw()
      .catch((error: unknown) => error);
    expect(duplicate).toBeInstanceOf(Error);
    expect(duplicate).not.toBeInstanceOf(RangeError);
    const unsupported = await stmt(db, "WITH x AS (SELECT 1) SELECT 1")
      .raw()
      .catch((error: unknown) => error);
    expect(unsupported).toBeInstanceOf(Error);
    expect(unsupported).not.toBeInstanceOf(RangeError);
  });

  it("first() counts and answers the column", async () => {
    expect(await stmt(db, "SELECT 1 AS n").first("n")).toBe(1);
    expect(await stmt(db, "SELECT 1 AS n WHERE 0").first()).toBeNull();
    expect(flushed().rows[0]!.queries).toBe(2);
  });

  it("counts missing or non-finite meta as zero", async () => {
    const odd = {
      prepare: () => ({
        bind() {
          return this;
        },
        all: async () => ({ results: [{ x: 1 }], meta: { rows_read: NaN } }),
        run: async () => ({ results: [] }),
        raw: async () => [],
        first: async () => null,
      }),
      batch: async (list: unknown[]) =>
        list.map(() => ({
          results: [],
          meta: { rows_read: Infinity, rows_written: 2.9 },
        })),
    } as unknown as D1Like;
    const m = metered(odd, "d-a", meter);
    await stmt(m, "SELECT 1").all();
    await stmt(m, "SELECT 1").run();
    await m.batch([stmt(m, "SELECT 1")] as never[]);
    const [row] = flushed().rows;
    // Three statements, the batch one query; NaN and Infinity count as 0.
    expect(row).toMatchObject({ requests: 1, queries: 3, rowsRead: 0 });
    expect(row!.rowsWritten).toBe(2);
  });
});

// --- the projection scanner against a real SQLite -------------------------

/**
 * SQLite's 147 keywords (https://www.sqlite.org/lang_keywords.html, read
 * 2026-12-08). Which of them may be a name depends on context, so the corpus
 * probes the installed SQLite instead of trusting this list for that.
 */
const SQLITE_KEYWORDS = `
ABORT ACTION ADD AFTER ALL ALTER ALWAYS ANALYZE AND AS ASC ATTACH AUTOINCREMENT
BEFORE BEGIN BETWEEN BY CASCADE CASE CAST CHECK COLLATE COLUMN COMMIT CONFLICT
CONSTRAINT CREATE CROSS CURRENT CURRENT_DATE CURRENT_TIME CURRENT_TIMESTAMP
DATABASE DEFAULT DEFERRABLE DEFERRED DELETE DESC DETACH DISTINCT DO DROP EACH
ELSE END ESCAPE EXCEPT EXCLUDE EXCLUSIVE EXISTS EXPLAIN FAIL FILTER FIRST
FOLLOWING FOR FOREIGN FROM FULL GENERATED GLOB GROUP GROUPS HAVING IF IGNORE
IMMEDIATE IN INDEX INDEXED INITIALLY INNER INSERT INSTEAD INTERSECT INTO IS
ISNULL JOIN KEY LAST LEFT LIKE LIMIT MATCH MATERIALIZED NATURAL NO NOT NOTHING
NOTNULL NULL NULLS OF OFFSET ON OR ORDER OTHERS OUTER OVER PARTITION PLAN
PRAGMA PRECEDING PRIMARY QUERY RAISE RANGE RECURSIVE REFERENCES REGEXP REINDEX
RELEASE RENAME REPLACE RESTRICT RETURNING RIGHT ROLLBACK ROW ROWS SAVEPOINT
SELECT SET TABLE TEMP TEMPORARY THEN TIES TO TRANSACTION TRIGGER UNBOUNDED UNION
UNIQUE UPDATE USING VACUUM VALUES VIEW VIRTUAL WHEN WHERE WINDOW WITH WITHOUT
`
  .trim()
  .split(/\s+/);

/** Projections whose duplicate result names collapse an all() row. */
const COLLAPSING = [
  'SELECT "id", "id" FROM t',
  'SELECT "window", "window" FROM t',
  'SELECT "id", "window" AS "id", "x" AS "x" FROM t',
  'SELECT "x", "x", "x" FROM t',
  'SELECT "t"."id", "u"."id" FROM t, u',
];

/** The corpus tables, for the real SQLite and the stand-in D1 alike. */
const CORPUS_SCHEMA = [
  'CREATE TABLE t (id INTEGER, window INTEGER, ordered INTEGER, a INTEGER, b INTEGER, c INTEGER, x TEXT, "x$union" INTEGER)',
  "CREATE TABLE u (id INTEGER, window INTEGER, x TEXT)",
  "CREATE TABLE d (id INTEGER, window INTEGER)",
  // Round 8: every INTEGER PRIMARY KEY shape SQLite can name rowid after,
  // a plain name, a numeric (array-index) name and a mixed-case one.
  "CREATE TABLE r (id INTEGER PRIMARY KEY, name TEXT, x TEXT)",
  'CREATE TABLE rnum ("0" INTEGER PRIMARY KEY, b TEXT)',
  'CREATE TABLE rmixed ("Id" INTEGER PRIMARY KEY, y INTEGER)',
  "INSERT INTO t VALUES (1, 2, 3, 4, 5, 6, 't', 7)",
  "INSERT INTO u VALUES (7, 8, 'u')",
  "INSERT INTO d VALUES (1, 2)",
  "INSERT INTO r VALUES (5, 'n', 'X')",
  "INSERT INTO rnum VALUES (9, 'q')",
  "INSERT INTO rmixed VALUES (3, 4)",
];

/** Column names SQLite really returns, duplicate names included. */
function columnNames(sqlite: DatabaseSync, sql: string): string[] {
  return sqlite
    .prepare(sql)
    .columns()
    .map((column) => column.name);
}

/**
 * Null when the guard agrees with SQLite's real column names in order, else
 * why not: a different name or order, or a refusal that does not name itself
 * as `raw()`. Names are folded (lowercase) exactly as the duplicate check
 * folds them, because SQLite names an unaliased column by its declared name
 * whatever the case of the reference.
 */
function guardDisagreement(sql: string, names: string[]): string | null {
  const fold = (list: string[]): string[] =>
    list.map((name) => name.toLowerCase());
  try {
    const guard = fold(projectionNames(sql));
    const real = fold(names);
    const same =
      guard.length === real.length &&
      guard.every((name, i) => name === real[i]);
    return same
      ? null
      : `guard ${JSON.stringify(guard)}, SQLite ${JSON.stringify(real)}`;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return message.startsWith("raw()")
      ? null
      : `refused without a name: ${message}`;
  }
}

/**
 * The differential corpus: every keyword as a bare and an AS alias in first,
 * middle and last position (kept only where SQLite accepts it), plus comments,
 * literals, quoted identifiers, subqueries, functions, modifiers, qualified
 * columns, every shape the reviews raised, and RETURNING projections.
 */
function projectionCorpus(sqlite: DatabaseSync): string[] {
  const corpus: string[] = [];
  // Generated statements are kept only when SQLite itself accepts them.
  const add = (sql: string): void => {
    try {
      sqlite.prepare(sql);
      corpus.push(sql);
    } catch {
      // The keyword cannot stand there: not valid SQL, so not a case.
    }
  };
  // Hand-written statements are kept as written: if SQLite rejects one, the
  // corpus is wrong and the test says so.
  const must = (sql: string): void => {
    corpus.push(sql);
  };

  for (const keyword of SQLITE_KEYWORDS) {
    for (const item of [`1 AS ${keyword}`, `1 ${keyword}`]) {
      add(`SELECT ${item}`); // last, at the end
      add(`SELECT ${item}, 2`); // first
      add(`SELECT 1, ${item}, 3`); // middle
      add(`SELECT ${item} FROM t`); // last, before FROM
      add(`SELECT 1, ${item} FROM t WHERE id = 1`);
    }
  }

  // A bind parameter is ONE token: `:from` is a parameter named from, not the
  // FROM clause. Every keyword names one in each position and expression.
  for (const keyword of SQLITE_KEYWORDS) {
    for (const param of [
      `:${keyword}`,
      `@${keyword}`,
      `$${keyword}`,
      `#${keyword}`,
      `$a::${keyword}(1,2)`,
    ]) {
      add(`SELECT ${param}`); // last, at the end
      add(`SELECT ${param}, 2`); // first
      add(`SELECT 1, ${param}, 3`); // middle
      add(`SELECT 0 + ${param} AS x, 2`); // inside an expression
      add(`SELECT coalesce(${param}, 1) AS x, 2`); // inside a call
      add(`SELECT (SELECT ${param}) AS x, 2`); // inside a subquery
      add(`SELECT 1 AS id WHERE ${param}`); // after the projection
    }
  }
  // `?` has no name; ?NNN is an indexed one.
  for (const param of ["?", "?1", "?12"]) {
    add(`SELECT ${param}`);
    add(`SELECT ${param}, 2`);
    add(`SELECT 1, ${param}, 3`);
    add(`SELECT 0 + ${param} AS x, 2`);
  }

  // Only a whole word is a keyword: names may start with one.
  must("SELECT 1 AS windowé, 2");
  must("SELECT 1 AS window$w, 2");
  must("SELECT x$union, 1 FROM t");

  // A projection ends at its first top-level clause.
  must("SELECT 1 AS id FROM t");
  must("SELECT 1 AS id WHERE 1");
  must("SELECT 1 AS id GROUP BY 1");
  must("SELECT count(*) AS n HAVING 1");
  must("SELECT 1 AS id ORDER BY 1");
  must("SELECT 1 AS id LIMIT 1");
  must("SELECT 1 AS id ORDER BY 1, 1");
  must("SELECT 1 AS id WINDOW w AS (ORDER BY 1)");
  must("SELECT 1 AS id WINDOW w AS (ORDER BY 1), w2 AS (PARTITION BY 1)");
  must("SELECT 1 AS window WINDOW w AS (ORDER BY 1)");
  must("SELECT 1 AS id WINDOW 'w' AS (ORDER BY 1)");
  must('SELECT 1 AS id WINDOW "w" AS (ORDER BY 1)');
  must("SELECT 1 AS id WINDOW `w` AS (ORDER BY 1)");
  must("SELECT 1 AS id WINDOW window AS (ORDER BY 1)");
  must(
    "SELECT 1 AS id FROM t WHERE id IN (SELECT id FROM u) ORDER BY 1 LIMIT 1",
  );

  // Comments hold commas, keywords and parentheses that are not SQL.
  must("SELECT 1 AS id /* , */");
  must("SELECT 1 AS id -- ,\n");
  must("SELECT 1 /* from, where */ AS id, 2");
  must("SELECT 1 AS id /* window */, 2");
  must("SELECT 1 AS id -- window\n, 2");
  must("SELECT /* order */ 1 AS id ORDER BY 1");
  must(
    "SELECT 1 AS id /* , from, where, group, having, window, order, limit */ FROM t",
  );
  must("SELECT 1 AS id -- , from, where, window\nFROM t");
  must("SELECT 1 /* ( */ AS id, 2 /* ) */");
  must("SELECT 1 AS id /* /* not nested */, 2");

  // String literals and quoted identifiers hold the same noise.
  must("SELECT 'from, where' AS x");
  must("SELECT 'a,b' AS x, 2");
  must("SELECT '(' AS x, 2");
  must("SELECT ')' AS x, 2");
  must("SELECT 'it''s, ok' AS x, 2");
  must("SELECT '--' AS x, 2");
  must("SELECT '/*' AS x, 2");
  must("SELECT 'window AS (' AS x, 2");
  must(`SELECT 1 AS "a,b", 2`);
  must(`SELECT 1 AS "window", 2`);
  must(`SELECT 1 AS "from", 2`);
  must(`SELECT 1 AS "it""s", 2`);
  must("SELECT 1 AS 'window', 2");
  must(`SELECT "window" FROM t`);
  must("SELECT `window` FROM t");

  // The remaining token classes: blobs, hex and float numbers, doubled
  // quotes and form feed whitespace.
  must("SELECT X'12ab' AS b, 2");
  must("SELECT X'' AS empty, 2");
  must("SELECT 0x1F AS h, 2");
  must("SELECT 1.5e2 AS f, .5 AS d, 1. AS e");
  must(`SELECT 1 AS "it""s", 2`);
  must("SELECT 1 AS `a``b`, 2");
  must("SELECT 1\u000cAS id,\u000c2");
  must("SELECT 1 AS id\u000cFROM t");

  // Nested subqueries are skipped by depth, not read as clauses.
  must("SELECT (SELECT 1 FROM (SELECT 2)) AS x ORDER BY 1, 1");
  must(
    "SELECT (SELECT count(*) FROM t WHERE t.id IN (SELECT id FROM u)) AS x, 2",
  );
  must("SELECT (SELECT window FROM t) AS x, 2");
  must("SELECT 1 AS x WHERE 1 IN (SELECT id FROM t UNION SELECT id FROM u)");
  must("SELECT 1 AS id FROM t WHERE id IN (SELECT id FROM u WHERE window = 8)");

  // Function calls: commas and clause words inside parentheses.
  must("SELECT count(*) AS n");
  must("SELECT count(*) AS n, max(id) AS m FROM t");
  must("SELECT group_concat(x, ',') AS g FROM t");
  must("SELECT coalesce(NULL, 1) AS x, 2");
  must("SELECT json_object('a', 1, 'b', 2) AS j");
  must("SELECT strftime('%Y', CURRENT_TIMESTAMP) AS y, 2");
  must("SELECT max(window) AS m FROM t");
  must("SELECT 1 AS ordered ORDER BY 1");
  must("SELECT abs(-1) AS x, length('a,b') AS y");

  // DISTINCT and ALL are modifiers, not projection items.
  must("SELECT DISTINCT 1 AS id, 2 AS window");
  must("SELECT ALL 1 AS id, 2");
  must("SELECT DISTINCT window FROM t");
  must("SELECT DISTINCT count(*) AS n");
  must("SELECT DISTINCT id, window FROM t");

  // Qualified columns.
  must("SELECT t.id FROM t");
  must("SELECT t.id, u.id AS uid FROM t, u");
  must("SELECT t.window, u.window AS uw FROM t, u");
  must("SELECT t.id AS tid, u.id AS uid, t.window FROM t, u");

  // Forms the earlier reviews raised; the guard may refuse them by name.
  must("WITH x AS (SELECT 1 AS id) SELECT id FROM x");
  must("SELECT [id] FROM (SELECT 1 AS id)");
  must("SELECT * FROM t");
  must("SELECT DISTINCT * FROM t JOIN u");
  must("SELECT ALL * FROM t");
  must("SELECT t.* FROM t");
  must("SELECT t . * FROM t");
  must('SELECT "t".* FROM t');
  must("SELECT 1 AS id UNION SELECT 2 AS id");
  must("SELECT 1 AS id UNION ALL SELECT 2");
  must("SELECT 1 AS id INTERSECT SELECT 2");
  must("SELECT 1 AS id EXCEPT SELECT 2");

  // RETURNING projects like SELECT; d is written only by these statements.
  must("INSERT INTO d (id) VALUES (10) RETURNING id");
  must("INSERT INTO d (id) VALUES (11) RETURNING id AS new_id");
  must("INSERT INTO d (id) VALUES (12) RETURNING id, window");
  must("INSERT INTO d (id) VALUES (13) RETURNING id AS window, window AS id");
  must("INSERT INTO d (id, window) VALUES (14, 15) RETURNING window AS id");
  must("UPDATE d SET id = 1 WHERE id = 1 RETURNING id");
  must("UPDATE d SET id = (SELECT max(id) FROM u) RETURNING id AS updated");
  must("DELETE FROM d WHERE id = 999 RETURNING id AS gone");

  // Round 6: the closed grammar's own forms, quoted as drizzle writes them.
  must('SELECT "id" FROM t');
  must('SELECT "id", "window" FROM t');
  must('SELECT "t"."id" FROM t');
  must('SELECT "t"."id" AS "tid" FROM t');
  must('SELECT "id" AS "x" FROM t');
  must('SELECT ("id" + 1) AS "x" FROM t');
  must('SELECT DISTINCT "id", "window" FROM t');
  must('SELECT "id" FROM t WHERE id IN (SELECT "id" FROM u) ORDER BY 1');
  must('INSERT INTO d ("id") VALUES (16) RETURNING "id"');
  must('INSERT INTO d ("id") VALUES (17) RETURNING "id";');
  must('INSERT INTO d ("id") VALUES (18) RETURNING "id", "window"');

  // Round 6, Opus's first scenario: IS [NOT] DISTINCT FROM is not a FROM
  // clause, in any position; a parenthesized one is one column.
  must("SELECT 1 AS id, 5 IS NOT DISTINCT FROM 6 AS x, 3 AS id");
  must("SELECT 1 AS id, 5 IS DISTINCT FROM 6 AS x, 3 AS id");
  must("SELECT 1 IS DISTINCT FROM 2 AS x, 3");
  must("SELECT 1 AS id, (1 IS NOT DISTINCT FROM 2) AS x");
  must("SELECT 1 AS id FROM t WHERE id IS DISTINCT FROM 2");
  must("SELECT 1 AS id FROM t WHERE id IS NOT DISTINCT FROM 2");

  // Round 6, Opus's second scenario: a wildcard in RETURNING, with and
  // without ';', alone and after an item.
  must("INSERT INTO d (id) VALUES (19) RETURNING id, *;");
  must("INSERT INTO d (id) VALUES (20) RETURNING *;");
  must("INSERT INTO d (id) VALUES (21) RETURNING *");
  must("UPDATE d SET id = 3 RETURNING id, *;");
  must("DELETE FROM d WHERE id = 998 RETURNING *;");

  // Round 8: rowid, oid and _rowid_ are named by SQLite after the INTEGER
  // PRIMARY KEY column, which the guard cannot see. An unaliased reference is
  // refused by name; an explicit alias is the output name and is accepted.
  must('SELECT "rowid" FROM r');
  must('SELECT "oid" FROM r');
  must('SELECT "_rowid_" FROM r');
  must('SELECT "ROWID" FROM r');
  must('SELECT "r"."rowid" FROM r');
  must('SELECT "b", "rowid" FROM rnum');
  must('SELECT "y", "_rowid_" FROM rmixed');
  must('UPDATE r SET "x" = \'Y\' RETURNING "rowid", "id"');
  must('INSERT INTO r ("id") VALUES (20) RETURNING "oid"');
  must('SELECT "rowid" AS "r" FROM r');
  must('SELECT "rowid" AS "r", "id" FROM r');
  must('SELECT "id" AS "rowid" FROM r');
  must('SELECT "b", "rowid" AS "r" FROM rnum');
  must('SELECT "ID" FROM rmixed');
  must('SELECT "rowid" AS "r", "ID" FROM rmixed');

  for (const sql of COLLAPSING) must(sql);
  return corpus;
}

/** Deterministic PRNG (mulberry32): the fuzz is identical on every run. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(list: readonly T[], next: () => number): T {
  return list[Math.floor(next() * list.length)] as T;
}

/** Projection atoms: one from every token class SQLite's tokenizer emits. */
const FUZZ_ATOMS = [
  "1",
  "0",
  "42",
  "0x1F",
  "1.5",
  "1e2",
  ".5",
  "1.",
  "NULL",
  "CURRENT_TIMESTAMP",
  "'a,b'",
  "'it''s'",
  "'from'",
  "'--'",
  "X'12ab'",
  "X''",
  ":from",
  "@limit",
  "$where",
  "#group",
  "?",
  "?1",
  "$a::b(1,2)",
  "id",
  "window",
  "ordered",
  "t.id",
  "u.x",
  // Round 8: references SQLite may rename to the INTEGER PRIMARY KEY.
  '"rowid"',
  '"oid"',
  '"_rowid_"',
  '"ROWID"',
  '"r"."rowid"',
  '"rnum"."oid"',
  '"a,b"',
  '"from"',
  "`window`",
  "[odd]",
  "count(*)",
  "max(id)",
  "abs(-1)",
  "coalesce(NULL, 1)",
  "json_object('a', 1, 'b', 2)",
  "(SELECT 1 FROM t)",
  "CASE WHEN 1 THEN 2 ELSE 3 END",
  // IS [NOT] DISTINCT FROM carries a FROM that is not the clause.
  "1 IS DISTINCT FROM 2",
  "1 IS NOT DISTINCT FROM 2",
];

/**
 * Round 8: aliases from a Unicode pool, ASCII, non-ASCII BMP, astral pairs,
 * lone surrogates, digits-only, __proto__ and case variants. A lone surrogate
 * and a digits-only name are refused by the guard, which the oracle allows
 * (a named refusal); the rest must match SQLite's real name.
 */
const FUZZ_ALIASES = [
  "",
  "",
  " AS id",
  " AS window",
  ' AS "from"',
  " AS 'window'",
  " id",
  " window",
  " AS x",
  " AS ordered",
  ' AS "x"',
  ' AS "X"',
  ' AS "é"',
  ' AS "É"',
  ' AS "名"',
  ' AS "Ω"',
  ' AS "😀"',
  ' AS "😀x"',
  ' AS "\uD800"',
  ' AS "\uDC00"',
  ' AS "a\uD800b"',
  ' AS "123"',
  ' AS "0"',
  ' AS "__proto__"',
  ' AS "constructor"',
  ' AS "ID"',
  ' AS "Id"',
];

const FUZZ_SEPARATORS = [
  "",
  " ",
  "\t",
  "\n",
  "\u000c",
  " /* , from */ ",
  " -- ,\n",
];

const FUZZ_TAILS = [
  "",
  "",
  " FROM t",
  " FROM r",
  " FROM rnum",
  " FROM rmixed",
  " WHERE id = 1",
  " ORDER BY 1",
  " LIMIT 1",
  " WINDOW w AS (ORDER BY 1)",
  " FROM t WHERE window = 2 ORDER BY 1 LIMIT 1",
];

/** One random SELECT mixing token classes in and around its projection. */
function fuzzStatement(next: () => number): string {
  const count = 1 + Math.floor(next() * 4);
  const items: string[] = [];
  for (let i = 0; i < count; i++) {
    items.push(pick(FUZZ_ATOMS, next) + pick(FUZZ_ALIASES, next));
  }
  const modifier = next() < 0.15 ? pick(["DISTINCT ", "ALL "], next) : "";
  const list = items.join("," + pick(FUZZ_SEPARATORS, next));
  let sql = `SELECT ${modifier}${list}${pick(FUZZ_TAILS, next)}`;
  if (next() < 0.1) sql += ";";
  return sql;
}

/** One random RETURNING statement: the projection after the real RETURNING. */
function fuzzReturning(next: () => number): string {
  const count = 1 + Math.floor(next() * 3);
  const items: string[] = [];
  for (let i = 0; i < count; i++) {
    items.push(pick(FUZZ_ATOMS, next) + pick(FUZZ_ALIASES, next));
  }
  const lead = pick(
    [
      "INSERT INTO d (id) VALUES (1)",
      "INSERT INTO d (id) SELECT id FROM d WHERE 0",
      "UPDATE d SET id = 1",
      "UPDATE d SET window = (SELECT max(window) FROM d)",
      "DELETE FROM d",
    ],
    next,
  );
  const sql = `${lead} RETURNING ${items.join("," + pick(FUZZ_SEPARATORS, next))}`;
  return next() < 0.5 ? sql + ";" : sql;
}

describe("the raw() projection scanner against SQLite", () => {
  it("agrees with SQLite on a generated projection corpus", () => {
    expect(SQLITE_KEYWORDS).toHaveLength(147);
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec(CORPUS_SCHEMA.join(";\n"));
    const corpus = projectionCorpus(sqlite);
    const disagreements: string[] = [];
    for (const sql of corpus) {
      let names: string[];
      try {
        names = columnNames(sqlite, sql);
      } catch (error) {
        // A corpus statement SQLite rejects is a corpus bug, not a guard
        // disagreement, but it still fails this test and names the SQL.
        const message = error instanceof Error ? error.message : String(error);
        disagreements.push(`${sql}\n  SQLite rejected the corpus: ${message}`);
        continue;
      }
      const why = guardDisagreement(sql, names);
      if (why !== null) disagreements.push(`${sql}\n  ${why}`);
    }
    expect({ corpus: corpus.length, disagreements }).toEqual({
      corpus: corpus.length,
      disagreements: [],
    });
  });

  it("agrees with SQLite on a seeded random projection fuzz", () => {
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec(CORPUS_SCHEMA.join(";\n"));
    const next = seeded(0x5eed);
    const disagreements: string[] = [];
    let checked = 0;
    // Round 8 added rowid tables to the tail pool, so more draws miss SQLite.
    for (let n = 0; n < 2500; n++) {
      const sql = fuzzStatement(next);
      let names: string[];
      try {
        names = columnNames(sqlite, sql);
      } catch {
        continue; // the generator can produce invalid SQL: not a case
      }
      checked++;
      const why = guardDisagreement(sql, names);
      if (why !== null) disagreements.push(`${sql}\n  ${why}`);
    }
    expect(disagreements).toEqual([]);
    // Most generated statements are valid: the fuzz really hit SQLite.
    expect(checked).toBeGreaterThan(1000);
  });

  it("refuses every generated RETURNING statement as a write", () => {
    const next = seeded(0x6e7);
    // A lone surrogate is refused before tokenizing, so it never reaches the
    // write rule; the UTF-16 test covers that refusal.
    const loneSurrogate = /\p{Cs}/u;
    const accepted: string[] = [];
    for (let n = 0; n < 1000; n++) {
      const sql = fuzzReturning(next);
      if (loneSurrogate.test(sql)) continue;
      try {
        projectionNames(sql);
        accepted.push(sql);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // The reason must be the write rule, never an accidental parse.
        if (!/writes go through batch/.test(message)) {
          throw new Error(`${sql}\n  refused for another reason: ${message}`);
        }
      }
    }
    expect(accepted).toEqual([]);
  });

  it("refuses the collapsing duplicate-name projections", async () => {
    for (const sql of CORPUS_SCHEMA) {
      await stmt(db, sql).run();
    }
    for (const sql of COLLAPSING) {
      await expect(stmt(db, sql).raw()).rejects.toThrow(/duplicate/);
    }
  });

  it("reads window as a name, so a duplicate behind it is refused", async () => {
    await stmt(db, 'CREATE TABLE t ("id" INTEGER, "x" INTEGER)').run();
    await stmt(db, "INSERT INTO t VALUES (1, 2)").run();
    // `window` is an alias, not the WINDOW clause: the last id is a third
    // column. If the scan dropped it, the names would be id, window and the
    // duplicate would go unseen.
    await expect(
      stmt(db, 'SELECT "id", "x" AS "window", "id" FROM t').raw(),
    ).rejects.toThrow(/duplicate/);
  });

  it("refuses a duplicate hidden behind a parenthesized bind parameter", async () => {
    const sqlite = new DatabaseSync(":memory:");
    sqlite.exec("CREATE TABLE t (id INTEGER, x INTEGER, other_id INTEGER)");
    for (const param of [":from", "@from", "$from"]) {
      const sql = `SELECT "id", (0 + ${param}) AS "x", "id" FROM t`;
      // SQLite projects three columns, two named id: an all() row keeps two
      // keys, and the static check sees the same collision.
      expect(columnNames(sqlite, sql)).toEqual(["id", "x", "id"]);
      expect(() => projectionWidth(sql)).toThrow(/duplicate/);
    }
    // Distinct names keep three keys and run.
    const sql = 'SELECT "id", (0 + :from) AS "x", "other_id" FROM t';
    const row = sqlite
      .prepare("SELECT 1 AS id, 0 + :from AS x, 3 AS other_id")
      .get() as Record<string, unknown>;
    expect(Object.keys(row)).toHaveLength(3);
    await expect(
      stmt(metered(rowD1([row]), "d-a", meter), sql).raw(),
    ).resolves.toEqual([[1, null, 3]]);
  });
});

describe("the ledger", () => {
  const run = async (owner: string, meter_: RequestMeter) => {
    const m = metered(d1, owner, meter_);
    await stmt(m, "SELECT 1 AS n").all();
  };

  it("keeps one row per owner, day and route", async () => {
    const ledger = createCostLedger();
    for (const route of ["GET /b", "GET /a", "GET /b"]) {
      const m = new RequestMeter();
      await run("d-a", m);
      flushMeter(ledger, m, route, AT, AT);
    }
    const rows = readCost(ledger, "d-a", {
      from: "2026-12-06",
      to: "2026-12-06",
    });
    expect(rows.map((r) => [r.route, r.requests])).toEqual([
      ["GET /a", 1],
      ["GET /b", 2],
    ]);
  });

  it("adds one request per owner the meter touched", async () => {
    const ledger = createCostLedger();
    await run("d-a", meter);
    await run("d-b", meter);
    flushMeter(ledger, meter, "GET /x", AT, AT);
    expect(
      readCost(ledger, "d-a", { from: "2026-12-06", to: "2026-12-06" })[0],
    ).toMatchObject({ requests: 1 });
    expect(
      readCost(ledger, "d-b", { from: "2026-12-06", to: "2026-12-06" })[0],
    ).toMatchObject({ requests: 1 });
  });

  it("a second flush of the same meter does nothing", async () => {
    const ledger = createCostLedger();
    await run("d-a", meter);
    flushMeter(ledger, meter, "GET /x", AT, AT);
    flushMeter(ledger, meter, "GET /x", AT, AT);
    expect(
      readCost(ledger, "d-a", { from: "2026-12-06", to: "2026-12-06" })[0]!
        .requests,
    ).toBe(1);
  });

  it("an untouched owner gets no row and does not start collection", async () => {
    const ledger = createCostLedger();
    metered(d1, "d-a", meter); // built, but no statement ran
    flushMeter(ledger, meter, "GET /x", AT, AT);
    expect(
      readCost(ledger, "d-a", { from: "2026-12-06", to: "2026-12-06" }),
    ).toEqual([]);
    expect(readCostSince(ledger, "d-a")).toBeNull();
  });

  it("starts collection at the first flush that recorded something", async () => {
    const ledger = createCostLedger();
    flushMeter(ledger, new RequestMeter(), "GET /x", AT, AT);
    expect(readCostSince(ledger, "d-a")).toBeNull();
    await run("d-a", meter);
    flushMeter(ledger, meter, "GET /x", AT, AT);
    expect(readCostSince(ledger, "d-a")).toEqual(AT);
  });

  it("keeps collection start per owner: another destination never moves it", async () => {
    const ledger = createCostLedger();
    const range = { from: "2026-12-06", to: "2026-12-09" };
    // B-only traffic: A's report is exactly unchanged, since included.
    const b = new RequestMeter();
    await run("d-b", b);
    flushMeter(ledger, b, "GET /x", AT, AT);
    expect(readCost(ledger, "d-a", range)).toEqual([]);
    expect(readCostSince(ledger, "d-a")).toBeNull();
    expect(readCostSince(ledger, "d-b")).toEqual(AT);
    // A starts later; B's traffic and B's eviction never move it.
    const a = new RequestMeter();
    await run("d-a", a);
    flushMeter(
      ledger,
      a,
      "GET /x",
      new Date("2026-12-07T08:00:00.000Z"),
      new Date("2026-12-07T08:00:00.000Z"),
    );
    const sinceA = readCostSince(ledger, "d-a");
    expect(sinceA).toEqual(new Date("2026-12-07T08:00:00.000Z"));
    const b2 = new RequestMeter();
    await run("d-b", b2);
    flushMeter(
      ledger,
      b2,
      "GET /y",
      new Date("2026-12-08T08:00:00.000Z"),
      new Date("2026-12-08T08:00:00.000Z"),
    );
    expect(readCostSince(ledger, "d-a")).toEqual(sinceA);
  });

  it("23:59:59.999Z and 00:00Z are two days", async () => {
    const ledger = createCostLedger();
    const late = new RequestMeter();
    await run("d-a", late);
    flushMeter(
      ledger,
      late,
      "GET /x",
      new Date("2026-12-06T23:59:59.999Z"),
      new Date("2026-12-06T23:59:59.999Z"),
    );
    const early = new RequestMeter();
    await run("d-a", early);
    flushMeter(
      ledger,
      early,
      "GET /x",
      new Date("2026-12-07T00:00:00.000Z"),
      new Date("2026-12-07T00:00:00.000Z"),
    );
    expect(
      readCost(ledger, "d-a", { from: "2026-12-06", to: "2026-12-07" }).map(
        (r) => r.day,
      ),
    ).toEqual(["2026-12-06", "2026-12-07"]);
  });

  it("evicts days older than keepDays", async () => {
    const ledger = createCostLedger({ keepDays: 2 });
    for (const day of ["2026-12-05", "2026-12-06", "2026-12-07"]) {
      const m = new RequestMeter();
      await run("d-a", m);
      flushMeter(
        ledger,
        m,
        "GET /x",
        new Date(day + "T12:00:00.000Z"),
        new Date(day + "T12:00:00.000Z"),
      );
    }
    expect(
      readCost(ledger, "d-a", { from: "2026-12-05", to: "2026-12-07" }).map(
        (r) => r.day,
      ),
    ).toEqual(["2026-12-06", "2026-12-07"]);
  });

  it("a delayed flush for an aged-out day records nothing", async () => {
    // The collection clock is monotonic: a cron flush of an old scheduled day
    // keeps that day as its bucket key, but cannot bring the day back.
    const ledger = createCostLedger({ keepDays: 2 });
    for (const day of ["2026-12-06", "2026-12-07", "2026-12-08"]) {
      const m = new RequestMeter();
      await run("d-a", m);
      flushMeter(
        ledger,
        m,
        "GET /x",
        new Date(day + "T12:00:00.000Z"),
        new Date(day + "T12:00:00.000Z"),
      );
    }
    const late = new RequestMeter();
    await run("d-a", late);
    flushMeter(
      ledger,
      late,
      "SCHEDULED 0 3 * * *",
      new Date("2026-12-06T12:00:00.000Z"),
      new Date("2026-12-08T12:00:00.000Z"),
    );
    expect(
      readCost(ledger, "d-a", { from: "2026-12-06", to: "2026-12-06" }),
    ).toEqual([]);
  });

  it("a flush collected earlier than the clock never moves retention backward", async () => {
    // A dated read advances the collection clock to 12-10.
    const ledger = createCostLedger({ keepDays: 2 });
    readCost(
      ledger,
      "d-a",
      { from: "2026-12-10", to: "2026-12-10" },
      new Date("2026-12-10T12:00:00.000Z"),
    );
    // A flush collected on an earlier day cannot bring the window back: with
    // the clock at 12-10, 12-08 is already past retention.
    const earlier = new RequestMeter();
    await run("d-a", earlier);
    flushMeter(
      ledger,
      earlier,
      "GET /x",
      new Date("2026-12-08T12:00:00.000Z"),
      new Date("2026-12-08T12:00:00.000Z"),
    );
    expect(
      readCost(ledger, "d-a", { from: "2026-12-08", to: "2026-12-08" }),
    ).toEqual([]);
    expect(readCostSince(ledger, "d-a")).toBeNull();
    // The clock's own day is still inside the window.
    const current = new RequestMeter();
    await run("d-a", current);
    flushMeter(
      ledger,
      current,
      "GET /y",
      new Date("2026-12-10T12:00:00.000Z"),
      new Date("2026-12-10T12:00:00.000Z"),
    );
    expect(
      readCost(ledger, "d-a", { from: "2026-12-10", to: "2026-12-10" }).map(
        (r) => r.route,
      ),
    ).toEqual(["GET /y"]);
  });

  it("a first flush whose bucket day is outside retention records nothing", async () => {
    // A delayed cron bucket from before the window, on a fresh ledger: the
    // collection instant decides retention, never the bucket.
    const ledger = createCostLedger({ keepDays: 2 });
    await run("d-a", meter);
    flushMeter(
      ledger,
      meter,
      "SCHEDULED 0 3 * * *",
      new Date("2026-12-01T03:00:00.000Z"),
      new Date("2026-12-08T12:00:00.000Z"),
    );
    expect(
      readCost(ledger, "d-a", { from: "2026-12-01", to: "2026-12-08" }),
    ).toEqual([]);
    expect(readCostSince(ledger, "d-a")).toBeNull();
  });

  it("a delayed in-window first flush keys the row by bucket and starts collection at the collection instant", async () => {
    const ledger = createCostLedger();
    await run("d-a", meter);
    const collected = new Date("2026-12-08T12:00:00.000Z");
    flushMeter(
      ledger,
      meter,
      "SCHEDULED 0 3 * * *",
      new Date("2026-12-06T03:00:00.000Z"),
      collected,
    );
    expect(
      readCost(ledger, "d-a", { from: "2026-12-06", to: "2026-12-06" }).map(
        (r) => [r.day, r.route],
      ),
    ).toEqual([["2026-12-06", "SCHEDULED 0 3 * * *"]]);
    expect(readCostSince(ledger, "d-a")).toEqual(collected);
  });

  it("expired data is not served by a read", async () => {
    const ledger = createCostLedger({ keepDays: 2 });
    for (const day of ["2026-12-06", "2026-12-07"]) {
      const m = new RequestMeter();
      await run("d-a", m);
      flushMeter(
        ledger,
        m,
        "GET /x",
        new Date(day + "T12:00:00.000Z"),
        new Date(day + "T12:00:00.000Z"),
      );
    }
    const range = { from: "2026-12-06", to: "2026-12-07" };
    expect(readCost(ledger, "d-a", range)).toHaveLength(2);
    // A week later the same rows are past retention, even though nothing
    // flushed in between: the read applies it too.
    expect(
      readCost(ledger, "d-a", range, new Date("2026-12-14T12:00:00.000Z")),
    ).toEqual([]);
  });

  it("evicts whole oldest days over maxEntries", async () => {
    const ledger = createCostLedger({ maxEntries: 1 });
    for (const day of ["2026-12-06", "2026-12-07"]) {
      const m = new RequestMeter();
      await run("d-a", m);
      flushMeter(
        ledger,
        m,
        "GET /x",
        new Date(day + "T12:00:00.000Z"),
        new Date(day + "T12:00:00.000Z"),
      );
    }
    expect(
      readCost(ledger, "d-a", { from: "2026-12-06", to: "2026-12-07" }).map(
        (r) => r.day,
      ),
    ).toEqual(["2026-12-07"]);
  });

  it("maxEntries bounds each owner: a noisy destination never evicts another", async () => {
    const ledger = createCostLedger({ maxEntries: 2 });
    // A's one row is on an older day: a global eviction would take it first.
    const a = new RequestMeter();
    await run("d-a", a);
    flushMeter(
      ledger,
      a,
      "GET /a",
      new Date("2026-12-05T12:00:00.000Z"),
      new Date("2026-12-05T12:00:00.000Z"),
    );
    for (const route of ["GET /b1", "GET /b2", "GET /b3"]) {
      const m = new RequestMeter();
      await run("d-b", m);
      flushMeter(ledger, m, route, AT, AT); // 2026-12-06: the current day
    }
    const range = { from: "2026-12-05", to: "2026-12-06" };
    expect(readCost(ledger, "d-a", range).map((r) => r.route)).toEqual([
      "GET /a",
    ]);
    expect(readCost(ledger, "d-b", range).map((r) => r.route)).toEqual([
      "GET /b1",
      "GET /b2",
    ]);
  });

  it("maxEntries below one day's keys never deletes the current day", async () => {
    const ledger = createCostLedger({ maxEntries: 2 });
    for (const route of ["GET /1", "GET /2", "GET /3"]) {
      const m = new RequestMeter();
      await run("d-a", m);
      flushMeter(ledger, m, route, AT, AT);
    }
    const day = { from: "2026-12-06", to: "2026-12-06" };
    // The third route key is refused; the kept ones still count.
    expect(readCost(ledger, "d-a", day).map((r) => r.route)).toEqual([
      "GET /1",
      "GET /2",
    ]);
    const again = new RequestMeter();
    await run("d-a", again);
    flushMeter(ledger, again, "GET /1", AT, AT);
    expect(
      readCost(ledger, "d-a", day).find((r) => r.route === "GET /1")?.requests,
    ).toBe(2);
  });

  it("refuses a route longer than 200 characters", async () => {
    const ledger = createCostLedger();
    await run("d-a", meter);
    expect(() => flushMeter(ledger, meter, "x".repeat(201), AT, AT)).toThrow(
      RangeError,
    );
    expect(() => flushMeter(ledger, meter, "", AT, AT)).toThrow(RangeError);
  });

  it("refuses a non-instant", async () => {
    const ledger = createCostLedger();
    await run("d-a", meter);
    expect(() =>
      flushMeter(ledger, meter, "GET /x", new Date(NaN), new Date(NaN)),
    ).toThrow(RangeError);
  });
});

describe("reading the ledger", () => {
  const ledgerWithBoth = async (): Promise<CostLedger> => {
    const ledger = createCostLedger();
    for (const owner of ["d-a", "d-b"]) {
      const m = new RequestMeter();
      const db_ = metered(d1, owner, m);
      await stmt(db_, "SELECT 1 AS n").all();
      flushMeter(ledger, m, "GET /" + owner, AT, AT);
    }
    return ledger;
  };

  it("answers only the caller's rows", async () => {
    const ledger = await ledgerWithBoth();
    const rows = readCost(ledger, "d-a", {
      from: "2026-12-06",
      to: "2026-12-06",
    });
    expect(rows.map((r) => r.route)).toEqual(["GET /d-a"]);
  });

  it("is empty for an owner with nothing, or a day outside the range", async () => {
    const ledger = await ledgerWithBoth();
    expect(
      readCost(ledger, "d-x", { from: "2026-12-06", to: "2026-12-06" }),
    ).toEqual([]);
    expect(
      readCost(ledger, "d-a", { from: "2026-12-07", to: "2026-12-07" }),
    ).toEqual([]);
  });

  it.each([
    ["bad format", "06/12/2026", "2026-12-06"],
    ["not a real day", "2026-02-30", "2026-02-30"],
    ["from after to", "2026-12-08", "2026-12-07"],
    ["a 32-day span", "2026-12-01", "2027-01-01"],
  ])("refuses %s", async (_name, from, to) => {
    const ledger = await ledgerWithBoth();
    expect(() => readCost(ledger, "d-a", { from, to })).toThrow(RangeError);
  });

  it("accepts a 31-day span", async () => {
    const ledger = await ledgerWithBoth();
    expect(() =>
      readCost(ledger, "d-a", { from: "2026-12-01", to: "2026-12-31" }),
    ).not.toThrow();
  });
});
