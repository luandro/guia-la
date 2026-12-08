// 07-12: the metered handle and the isolate ledger, unit by unit. The stand-in
// D1 is the real one (packages/testing), so meta is what a query really
// reports: rows_read is a lower bound there, exact values are asserted only
// for queries and requests.
import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it } from "vitest";

import {
  RequestMeter,
  createCostLedger,
  flushMeter,
  metered,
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
    const rows = await stmt(db, "SELECT b, a FROM t").raw();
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

  it("refuses a raw() row that lost a duplicate column", async () => {
    await stmt(db, "CREATE TABLE a (id INTEGER)").run();
    await stmt(db, "CREATE TABLE b (id INTEGER)").run();
    await stmt(db, "INSERT INTO a VALUES (1)").run();
    await stmt(db, "INSERT INTO b VALUES (2)").run();
    // all() rows are objects: two id columns collapse to one key, so the
    // positional mapping would answer [2] where raw() answers [1, 2].
    await expect(stmt(db, "SELECT a.id, b.id FROM a, b").raw()).rejects.toThrow(
      /duplicate/,
    );
    // Distinct names map fine, in select order.
    expect(
      await stmt(db, "SELECT b.id AS bid, a.id AS aid FROM a, b").raw(),
    ).toEqual([[2, 1]]);
  });

  it("ignores commas inside SQL comments", async () => {
    // A comment is not part of the projection: `/* , */` adds no column.
    expect(await stmt(db, "SELECT 1 AS id /* , */").raw()).toEqual([[1]]);
    expect(await stmt(db, "SELECT 1 AS id -- ,\n").raw()).toEqual([[1]]);
  });

  it("refuses an unsupported projection form by name", async () => {
    await expect(
      stmt(db, "WITH x AS (SELECT 1 AS id) SELECT id FROM x").raw(),
    ).rejects.toThrow(/WITH/);
    await expect(
      stmt(db, "SELECT [id] FROM (SELECT 1 AS id)").raw(),
    ).rejects.toThrow(/bracket/);
  });

  it.each([
    "SELECT * FROM w",
    "SELECT DISTINCT * FROM w JOIN u",
    "SELECT ALL * FROM w",
    "SELECT w.* FROM w",
    "SELECT w . * FROM w",
    'SELECT "w".* FROM w',
  ])("refuses a wildcard projection: %s", async (sql) => {
    await stmt(db, "CREATE TABLE w (id INTEGER)").run();
    await stmt(db, "CREATE TABLE u (id INTEGER)").run();
    await expect(stmt(db, sql).raw()).rejects.toThrow(/wildcard/);
  });

  it("ends the projection at the first top-level clause", async () => {
    // ORDER BY's list is not a projection: two sort keys, one column.
    await expect(
      stmt(db, "SELECT 1 AS id ORDER BY 1, 1").raw(),
    ).resolves.toEqual([[1]]);
    await expect(stmt(db, "SELECT 1 AS id WHERE 0").raw()).resolves.toEqual([]);
    await expect(stmt(db, "SELECT 1 AS id GROUP BY 1").raw()).resolves.toEqual([
      [1],
    ]);
    await expect(
      stmt(db, "SELECT count(*) AS n HAVING 1").raw(),
    ).resolves.toEqual([[1]]);
    await expect(stmt(db, "SELECT 1 AS id LIMIT 1").raw()).resolves.toEqual([
      [1],
    ]);
    await expect(
      stmt(db, "SELECT 1 AS id WINDOW w AS (ORDER BY 1)").raw(),
    ).resolves.toEqual([[1]]);
  });

  it("does not end the projection at a keyword inside quotes, identifiers or parentheses", async () => {
    await expect(
      stmt(db, "SELECT 'from, where' AS x ORDER BY 1, 1").raw(),
    ).resolves.toEqual([["from, where"]]);
    await expect(
      stmt(db, "SELECT 1 AS ordered ORDER BY 1").raw(),
    ).resolves.toEqual([[1]]);
    await expect(
      stmt(db, "SELECT count(*) AS n ORDER BY 1, 1").raw(),
    ).resolves.toEqual([[1]]);
    await expect(
      stmt(db, "SELECT (SELECT 1 FROM (SELECT 2)) AS x ORDER BY 1, 1").raw(),
    ).resolves.toEqual([[1]]);
  });

  it("refuses a duplicate column in RETURNING", async () => {
    await stmt(db, "CREATE TABLE r (id INTEGER)").run();
    // RETURNING projects like SELECT: two columns named id collapse to one.
    await expect(
      stmt(db, "INSERT INTO r (id) VALUES (1) RETURNING id, id").raw(),
    ).rejects.toThrow(/duplicate/);
    // Distinct aliases map fine, in projection order.
    expect(
      await stmt(
        db,
        "INSERT INTO r (id) VALUES (2) RETURNING id AS new_id",
      ).raw(),
    ).toEqual([[2]]);
  });

  it("the projection guard's error is not a RangeError", async () => {
    await stmt(db, "CREATE TABLE c1 (id INTEGER)").run();
    await stmt(db, "CREATE TABLE c2 (id INTEGER)").run();
    await stmt(db, "INSERT INTO c1 VALUES (1)").run();
    await stmt(db, "INSERT INTO c2 VALUES (2)").run();
    const duplicate = await stmt(db, "SELECT c1.id, c2.id FROM c1, c2")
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
