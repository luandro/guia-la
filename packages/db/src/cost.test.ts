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
  flushMeter(ledger, meter, route, at);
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
      flushMeter(ledger, m, route, AT);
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
    flushMeter(ledger, meter, "GET /x", AT);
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
    flushMeter(ledger, meter, "GET /x", AT);
    flushMeter(ledger, meter, "GET /x", AT);
    expect(
      readCost(ledger, "d-a", { from: "2026-12-06", to: "2026-12-06" })[0]!
        .requests,
    ).toBe(1);
  });

  it("an untouched owner gets no row and does not start collection", async () => {
    const ledger = createCostLedger();
    metered(d1, "d-a", meter); // built, but no statement ran
    flushMeter(ledger, meter, "GET /x", AT);
    expect(
      readCost(ledger, "d-a", { from: "2026-12-06", to: "2026-12-06" }),
    ).toEqual([]);
    expect(ledger.since).toBeNull();
  });

  it("starts collection at the first flush that recorded something", async () => {
    const ledger = createCostLedger();
    flushMeter(ledger, new RequestMeter(), "GET /x", AT);
    expect(ledger.since).toBeNull();
    await run("d-a", meter);
    flushMeter(ledger, meter, "GET /x", AT);
    expect(ledger.since).toEqual(AT);
  });

  it("23:59:59.999Z and 00:00Z are two days", async () => {
    const ledger = createCostLedger();
    const late = new RequestMeter();
    await run("d-a", late);
    flushMeter(ledger, late, "GET /x", new Date("2026-12-06T23:59:59.999Z"));
    const early = new RequestMeter();
    await run("d-a", early);
    flushMeter(ledger, early, "GET /x", new Date("2026-12-07T00:00:00.000Z"));
    expect(
      readCost(ledger, "d-a", { from: "2026-12-06", to: "2026-12-07" }).map(
        (r) => r.day,
      ),
    ).toEqual(["2026-12-06", "2026-12-07"]);
  });

  it("evicts days older than keepDays and moves since to the oldest kept day", async () => {
    const ledger = createCostLedger({ keepDays: 2 });
    for (const day of ["2026-12-05", "2026-12-06", "2026-12-07"]) {
      const m = new RequestMeter();
      await run("d-a", m);
      flushMeter(ledger, m, "GET /x", new Date(day + "T12:00:00.000Z"));
    }
    expect(
      readCost(ledger, "d-a", { from: "2026-12-05", to: "2026-12-07" }).map(
        (r) => r.day,
      ),
    ).toEqual(["2026-12-06", "2026-12-07"]);
    expect(ledger.since).toEqual(new Date("2026-12-06T00:00:00.000Z"));
  });

  it("evicts whole oldest days over maxEntries", async () => {
    const ledger = createCostLedger({ maxEntries: 1 });
    for (const day of ["2026-12-06", "2026-12-07"]) {
      const m = new RequestMeter();
      await run("d-a", m);
      flushMeter(ledger, m, "GET /x", new Date(day + "T12:00:00.000Z"));
    }
    expect(
      readCost(ledger, "d-a", { from: "2026-12-06", to: "2026-12-07" }).map(
        (r) => r.day,
      ),
    ).toEqual(["2026-12-07"]);
  });

  it("refuses a route longer than 200 characters", async () => {
    const ledger = createCostLedger();
    await run("d-a", meter);
    expect(() => flushMeter(ledger, meter, "x".repeat(201), AT)).toThrow(
      RangeError,
    );
    expect(() => flushMeter(ledger, meter, "", AT)).toThrow(RangeError);
  });

  it("refuses a non-instant", async () => {
    const ledger = createCostLedger();
    await run("d-a", meter);
    expect(() => flushMeter(ledger, meter, "GET /x", new Date(NaN))).toThrow(
      RangeError,
    );
  });
});

describe("reading the ledger", () => {
  const ledgerWithBoth = async (): Promise<CostLedger> => {
    const ledger = createCostLedger();
    for (const owner of ["d-a", "d-b"]) {
      const m = new RequestMeter();
      const db_ = metered(d1, owner, m);
      await stmt(db_, "SELECT 1 AS n").all();
      flushMeter(ledger, m, "GET /" + owner, AT);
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
