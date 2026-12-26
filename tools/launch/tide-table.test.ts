// The published tide table a launch loads: every day of the year, through the
// real schema and the API's own reading of it, against the printed figures.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { beforeAll, describe, expect, it } from "vitest";

import { localParts } from "../../apps/api/src/boats";
import { parseSeries, resolveTideDay } from "../../apps/api/src/tides";
import { parseCheckedContent } from "../../packages/contracts/src/checked-content";
import { tideTableOf } from "../../packages/contracts/src/tide-tables";
import { contentSql } from "./content-sql";
import { sampleContent } from "./sample-content";
import { parseTideTable, tideRows } from "./tide-table";
import printed from "./tides/ilha-do-mosqueiro-2027.json" with { type: "json" };
import { repoRoot } from "./worker-config";

const ZONE = "America/Belem";
const days = Object.entries(printed.days);

/** The rows of a freshly loaded database, as the API's repository reads them. */
function loadedRows(times = 1) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const dir = join(repoRoot, "packages/db/drizzle");
  for (const name of readdirSync(dir)
    .filter((n) => n.endsWith(".sql"))
    .sort()) {
    db.exec(readFileSync(join(dir, name), "utf8"));
  }
  const parsed = parseCheckedContent(sampleContent(new Date()), "pt-BR");
  if (!parsed.ok) throw new Error(parsed.error.message);
  for (let i = 0; i < times; i++) db.exec(contentSql(parsed.value, "test"));
  return db
    .prepare("SELECT * FROM tide_observations ORDER BY valid_from")
    .all()
    .map((row) => ({
      id: row.id,
      stationId: row.station_id,
      source: row.source,
      fetchedAt: new Date(row.fetched_at as number),
      validFrom: new Date(row.valid_from as number),
      validUntil: new Date(row.valid_until as number),
      points: JSON.parse(row.points as string) as unknown,
    }));
}

describe("the Navy's table for Ilha do Mosqueiro, 2027", () => {
  const series: NonNullable<ReturnType<typeof parseSeries>>[] = [];
  beforeAll(() => {
    for (const row of loadedRows(2)) {
      const one = parseSeries(row);
      if (one === null) throw new Error(`malformed: ${String(row.id)}`);
      series.push(one);
    }
  });
  const on = (at: string) =>
    resolveTideDay({ at: new Date(at), zone: ZONE, series, statuses: [] });

  it("has every day of the year and all 1409 tides, and loading twice keeps one copy", () => {
    expect(days).toHaveLength(365);
    expect(series).toHaveLength(12);
    expect(series.flatMap((s) => s.points)).toHaveLength(1409);
  });

  it("shows each day exactly the printed times and heights", () => {
    for (const [date, line] of days) {
      const day = on(`${date}T12:00:00-03:00`);
      if (!day.available) throw new Error(`${date}: ${day.reason}`);
      const shown = day.points
        .map(
          (p) =>
            localParts(new Date(p.at), ZONE).time.replace(":", "") +
            ` ${p.heightM.toFixed(2).replace(".", ",")}`,
        )
        .join(" ");
      expect(`${date} ${shown}`).toBe(`${date} ${line}`);
      expect(day.table).toEqual(tideTableOf(printed));
      expect(day.points.every((p) => p.turn !== undefined)).toBe(true);
    }
  });

  it("answers on the first and the last second of the year, and not outside it", () => {
    expect(on("2027-01-01T00:00:00-03:00").available).toBe(true);
    expect(on("2027-12-31T23:59:58-03:00").available).toBe(true);
    expect(on("2026-12-31T23:59:59-03:00")).toMatchObject({
      available: false,
      reason: "no_series",
    });
    expect(on("2028-01-01T00:00:00-03:00")).toMatchObject({
      available: false,
      reason: "stale",
    });
  });

  // A mistyped figure shows up as a tide too soon, too late or on the wrong
  // side of the last one. The Navy prints no low between these two highs.
  it("alternates high and low, 4 to 9 hours apart, but for the one low the Navy leaves out", () => {
    const tides = series.flatMap((s) => s.points);
    const odd = tides.flatMap((tide, i) => {
      const last = tides[i - 1];
      if (last === undefined) return [];
      const hours = (tide.at - last.at) / 3_600_000;
      const turned = tide.heightM > 1.95 !== last.heightM > 1.95;
      return turned && hours > 4 && hours < 9
        ? []
        : [new Date(last.at).toISOString(), new Date(tide.at).toISOString()];
    });
    expect(odd).toEqual([
      "2027-03-31T20:49:00.000Z",
      "2027-04-01T09:40:00.000Z",
    ]);
  });
});

describe("parseTideTable", () => {
  const with1 = (line: string) => ({
    ...printed,
    days: { ...printed.days, "2027-02-01": line },
  });
  it("accepts the table", () => {
    expect(tideRows(parseTideTable(printed))).toHaveLength(12);
  });
  it.each([
    ["a line it can't read", with1("0031 1.26"), "2027-02-01"],
    ["a time that doesn't exist", with1("0031 1,26 2460 2,64"), "2027-02-01"],
    ["times out of order", with1("0706 2,64 0031 1,26"), "2027-02-01"],
    ["a source nobody credits", { ...printed, source: "other" }, "other"],
  ])("refuses %s", (_name, table, message) => {
    expect(() => tideRows(parseTideTable(table))).toThrow(message);
  });
  it("refuses a year with a day missing", () => {
    const rest = Object.fromEntries(
      days.filter(([date]) => date !== "2027-02-01"),
    );
    expect(() => parseTideTable({ ...printed, days: rest })).toThrow(
      "2027-02-01",
    );
  });
});
