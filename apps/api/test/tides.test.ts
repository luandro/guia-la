// Pure tide-day logic (07-4c; legacy #62): the local day, honest states.
import { describe, expect, it, vi } from "vitest";

import {
  MAX_POINTS,
  MAX_SERIES_AGE_MS,
  parseSeries,
  resolveTideDay,
} from "../src/tides";
import type { FetchStatus, Series } from "../src/tides";

const BELEM = "America/Belem";
const iso = (s: string) => new Date(s);
const ms = (s: string) => Date.parse(s);

function series(over: Partial<Series> = {}): Series {
  return {
    id: "s1",
    stationId: "st",
    source: "src",
    fetchedAt: iso("2026-12-05T12:00:00Z"),
    validFrom: iso("2026-12-01T03:00:00Z"),
    validUntil: iso("2026-12-31T02:59:59Z"),
    points: [
      { at: ms("2026-12-06T02:59:59.999Z"), heightM: 1 },
      { at: ms("2026-12-06T03:00:00.000Z"), heightM: 2 },
      { at: ms("2026-12-06T12:00:00.000Z"), heightM: 3 },
      { at: ms("2026-12-07T02:59:59.999Z"), heightM: 4 },
      { at: ms("2026-12-07T03:00:00.000Z"), heightM: 5 },
    ],
    ...over,
  };
}
const status = (over: Partial<FetchStatus> = {}): FetchStatus => ({
  source: "src",
  status: "ok",
  lastSuccessAt: iso("2026-12-05T12:00:00Z"),
  ...over,
});
const resolve = (
  at: string,
  s: Series[],
  st: FetchStatus[] = [status()],
  zone = BELEM,
  malformed = 0,
) => resolveTideDay({ at: iso(at), zone, series: s, statuses: st, malformed });

describe("resolveTideDay: the local day", () => {
  it("returns only the points inside the local day, half-open at both ends", () => {
    const r = resolve("2026-12-06T12:00:00Z", [series()]);
    expect(r.available).toBe(true);
    if (!r.available) return;
    expect(r.localDate).toBe("2026-12-06");
    expect(r.points.map((p) => p.heightM)).toEqual([2, 3, 4]);
  });

  it("21:30 local with UTC already on the next day is still the same local day", () => {
    const r = resolve("2026-12-07T00:30:00Z", [series()]);
    expect(r.available && r.localDate).toBe("2026-12-06");
    expect(r.available && r.points.map((p) => p.heightM)).toEqual([2, 3, 4]);
  });

  it("23:59:59 is still the day; 00:00:00 local is the next day", () => {
    const before = resolve("2026-12-07T02:59:59Z", [series()]);
    const after = resolve("2026-12-07T03:00:00Z", [series()]);
    expect(before.available && before.localDate).toBe("2026-12-06");
    expect(after.available && after.localDate).toBe("2026-12-07");
    expect(after.available && after.points.map((p) => p.heightM)).toEqual([5]);
  });

  it("a 23-hour DST day (America/New_York, 8 Mar 2026) has its own bounds", () => {
    const s = series({
      validFrom: iso("2026-03-01T00:00:00Z"),
      validUntil: iso("2026-03-31T00:00:00Z"),
      fetchedAt: iso("2026-03-07T00:00:00Z"),
      points: [
        { at: ms("2026-03-08T04:59:59.999Z"), heightM: 1 },
        { at: ms("2026-03-08T05:00:00.000Z"), heightM: 2 },
        { at: ms("2026-03-09T03:59:59.999Z"), heightM: 3 },
        { at: ms("2026-03-09T04:00:00.000Z"), heightM: 4 },
      ],
    });
    const r = resolve(
      "2026-03-08T15:00:00Z",
      [s],
      [status()],
      "America/New_York",
    );
    expect(r.available && r.localDate).toBe("2026-03-08");
    expect(r.available && r.points.map((p) => p.heightM)).toEqual([2, 3]);
  });

  it("sorts points even if given out of order", () => {
    const s = series();
    s.points = [...s.points].reverse();
    const r = resolve("2026-12-06T12:00:00Z", [s]);
    expect(r.available && r.points.map((p) => p.heightM)).toEqual([2, 3, 4]);
  });
});

describe("resolveTideDay: the local date key", () => {
  // America/St_Johns on 2009-11-01: clocks went back at 00:01 NDT to 23:01 NST
  // on 31 Oct, so 31 Oct 23:01-23:59 and 1 Nov 00:00 happen twice. The local
  // day of 1 Nov is not one run of instants.
  const SJ = "America/St_Johns";
  const sj = series({
    validFrom: iso("2009-10-25T00:00:00Z"),
    validUntil: iso("2009-11-10T00:00:00Z"),
    fetchedAt: iso("2009-10-30T00:00:00Z"),
    points: [
      { at: ms("2009-11-01T02:29:59Z"), heightM: 1 }, // 31 Oct 23:59:59 NDT
      { at: ms("2009-11-01T02:30:30Z"), heightM: 2 }, // 1 Nov 00:00:30 NDT
      { at: ms("2009-11-01T02:45:00Z"), heightM: 3 }, // 31 Oct 23:15 NST (again)
      { at: ms("2009-11-01T12:00:00Z"), heightM: 4 }, // 1 Nov 08:30 NST
      { at: ms("2009-11-02T03:29:59Z"), heightM: 5 }, // 1 Nov 23:59:59 NST
      { at: ms("2009-11-02T03:30:00Z"), heightM: 6 }, // 2 Nov 00:00 NST
    ],
  });
  const at = (instant: string) =>
    resolveTideDay({
      at: iso(instant),
      zone: SJ,
      series: [sj],
      statuses: [status()],
      malformed: 0,
    });

  it("1 Nov keeps only points whose local date is 1 Nov, skipping the repeated 31 Oct hour", () => {
    const r = at("2009-11-01T05:00:00Z");
    expect(r.available && r.localDate).toBe("2009-11-01");
    expect(r.available && r.points.map((p) => p.heightM)).toEqual([2, 4, 5]);
  });

  it("31 Oct includes the repeated 23:15 NST point", () => {
    const r = at("2009-10-31T12:00:00Z");
    expect(r.available && r.localDate).toBe("2009-10-31");
    expect(r.available && r.points.map((p) => p.heightM)).toEqual([1, 3]);
  });

  it("validity is capped at the next local date change, not a 24 h guess", () => {
    const first = at("2009-10-31T12:00:00Z");
    expect(first.available && first.validUntil).toEqual(
      iso("2009-11-01T02:30:00Z"),
    );
    const second = at("2009-11-01T05:00:00Z");
    expect(second.available && second.validUntil).toEqual(
      iso("2009-11-02T03:30:00Z"),
    );
  });
});

describe("resolveTideDay: honest states", () => {
  it("no series is no_series with nothing else", () => {
    expect(resolve("2026-12-06T12:00:00Z", [], [])).toEqual({
      available: false,
      reason: "no_series",
      localDate: "2026-12-06",
      lastGoodFetchAt: null,
    });
  });

  it("a series that starts after the day does not cover it", () => {
    const s = series({ validFrom: iso("2026-12-08T03:00:00Z") });
    const r = resolve("2026-12-06T12:00:00Z", [s], []);
    expect(r).toMatchObject({ available: false, reason: "no_series" });
  });

  it("a covering series with no point inside the day is stale (never another day's points)", () => {
    const s = series({
      points: [{ at: ms("2026-12-08T10:00:00Z"), heightM: 1 }],
    });
    const r = resolve("2026-12-06T12:00:00Z", [s], []);
    expect(r).toMatchObject({ available: false, reason: "stale" });
    expect("points" in r).toBe(false);
  });

  it("the newest covering series is the only candidate: no points today means stale, not an older fetch", () => {
    const older = series({ id: "old", fetchedAt: iso("2026-12-01T00:00:00Z") });
    const newest = series({
      id: "new",
      fetchedAt: iso("2026-12-05T00:00:00Z"),
      points: [{ at: ms("2026-12-09T10:00:00Z"), heightM: 7 }],
    });
    const r = resolve("2026-12-06T12:00:00Z", [older, newest]);
    expect(r).toMatchObject({ available: false, reason: "stale" });
  });

  it("valid_until is inclusive at second precision: ending 1 s before day end still covers", () => {
    const edge = (end: string) =>
      series({ validUntil: iso(end), fetchedAt: iso("2026-12-05T12:00:00Z") });
    expect(
      resolve("2026-12-06T12:00:00Z", [edge("2026-12-07T02:59:59Z")]).available,
    ).toBe(true);
    expect(
      resolve("2026-12-06T12:00:00Z", [edge("2026-12-07T02:59:58.999Z")]),
    ).toMatchObject({
      available: false,
      reason: "stale",
    });
  });

  it("a series that starts inside the day (partial day) is stale", () => {
    const s = series({ validFrom: iso("2026-12-06T15:00:00Z") });
    const r = resolve("2026-12-06T12:00:00Z", [s], []);
    expect(r).toMatchObject({ available: false, reason: "stale" });
    expect("points" in r).toBe(false);
  });

  it("a series fetched after the response instant is excluded; a valid covering row still wins", () => {
    const future = series({
      id: "future",
      fetchedAt: iso("2026-12-06T12:00:01Z"),
      points: [{ at: ms("2026-12-06T12:00:00Z"), heightM: 99 }],
    });
    const r = resolve("2026-12-06T12:00:00Z", [future, series()]);
    expect(r.available && r.series.id).toBe("s1");
    expect(r.available && r.points.map((p) => p.heightM)).toEqual([2, 3, 4]);
    const only = resolve("2026-12-06T12:00:00Z", [future], []);
    expect(only).toMatchObject({ available: false });
    expect(JSON.stringify(only)).not.toContain("99");
  });

  it("diagnostics are scoped to the sources of the series involved", () => {
    const ended = series({ validUntil: iso("2026-12-04T03:00:00Z") });
    const r = resolve(
      "2026-12-06T12:00:00Z",
      [ended],
      [status({ source: "unrelated", status: "failed" }), status()],
    );
    expect(r).toMatchObject({ available: false, reason: "stale" });
    // With no series at all, any failed fetch is still the honest answer.
    const none = resolve(
      "2026-12-06T12:00:00Z",
      [],
      [status({ source: "unrelated", status: "failed" })],
    );
    expect(none).toMatchObject({ reason: "provider_failed" });
  });

  it("only malformed series rows: series_invalid, last good fetch kept", () => {
    const r = resolve("2026-12-06T12:00:00Z", [], [status()], BELEM, 2);
    expect(r).toEqual({
      available: false,
      reason: "series_invalid",
      localDate: "2026-12-06",
      lastGoodFetchAt: iso("2026-12-05T12:00:00Z"),
    });
    const failed = resolve(
      "2026-12-06T12:00:00Z",
      [],
      [status({ status: "failed" })],
      BELEM,
      2,
    );
    expect(failed).toMatchObject({ reason: "provider_failed" });
  });

  it("a window that ended before the day is stale, with the last good fetch", () => {
    const s = series({ validUntil: iso("2026-12-04T03:00:00Z") });
    const r = resolve("2026-12-06T12:00:00Z", [s]);
    expect(r).toEqual({
      available: false,
      reason: "stale",
      localDate: "2026-12-06",
      lastGoodFetchAt: iso("2026-12-05T12:00:00Z"),
    });
  });

  it("a window that ends inside the day is stale, never a half day of points", () => {
    const s = series({ validUntil: iso("2026-12-06T18:00:00Z") });
    const r = resolve("2026-12-06T12:00:00Z", [s]);
    expect(r).toMatchObject({ available: false, reason: "stale" });
    expect("points" in r).toBe(false);
  });

  it("a covering series whose valid_until is already before the instant is stale", () => {
    // 23:59:59 local on 6 Dec: the series still covers the day by the
    // second-precision rule (valid_until >= dayEnd - 1000) but has expired at
    // the instant 500 ms later. It must not answer.
    const s = series({ validUntil: iso("2026-12-07T02:59:59Z") });
    const r = resolve("2026-12-07T02:59:59.500Z", [s]);
    expect(r).toMatchObject({ available: false, reason: "stale" });
    expect("points" in r).toBe(false);
  });

  it("a covering series older than the threshold is stale; exactly at it is fresh", () => {
    const now = "2026-12-06T12:00:00Z";
    const at = (age: number) => series({ fetchedAt: new Date(ms(now) - age) });
    expect(resolve(now, [at(MAX_SERIES_AGE_MS)]).available).toBe(true);
    const old = resolve(
      now,
      [at(MAX_SERIES_AGE_MS + 1)],
      [status({ lastSuccessAt: iso("2026-11-01T00:00:00Z") })],
    );
    expect(old).toMatchObject({
      available: false,
      reason: "stale",
      lastGoodFetchAt: iso("2026-11-01T00:00:00Z"),
    });
  });

  it("a status of stale makes a covering series stale", () => {
    const r = resolve(
      "2026-12-06T12:00:00Z",
      [series()],
      [status({ status: "stale" })],
    );
    expect(r).toMatchObject({ available: false, reason: "stale" });
  });

  it("failed status and no covering series is provider_failed with the last good fetch", () => {
    const r = resolve(
      "2026-12-06T12:00:00Z",
      [],
      [
        status({
          status: "failed",
          lastSuccessAt: iso("2026-12-01T00:00:00Z"),
        }),
      ],
    );
    expect(r).toEqual({
      available: false,
      reason: "provider_failed",
      localDate: "2026-12-06",
      lastGoodFetchAt: iso("2026-12-01T00:00:00Z"),
    });
  });

  it("failed status never null-fills: no last success means null", () => {
    const r = resolve(
      "2026-12-06T12:00:00Z",
      [],
      [status({ status: "failed", lastSuccessAt: null })],
    );
    expect(r).toMatchObject({
      reason: "provider_failed",
      lastGoodFetchAt: null,
    });
  });

  it("failed beats stale when nothing covers", () => {
    const s = series({ validUntil: iso("2026-12-04T03:00:00Z") });
    const r = resolve(
      "2026-12-06T12:00:00Z",
      [s],
      [status({ status: "failed" })],
    );
    expect(r).toMatchObject({ available: false, reason: "provider_failed" });
  });

  it("a failed latest fetch for the covering series' source is provider_failed, never served as fresh", () => {
    const r = resolve(
      "2026-12-06T12:00:00Z",
      [series()],
      [
        status({
          status: "failed",
          lastSuccessAt: iso("2026-12-04T00:00:00Z"),
        }),
      ],
    );
    expect(r).toEqual({
      available: false,
      reason: "provider_failed",
      localDate: "2026-12-06",
      lastGoodFetchAt: iso("2026-12-04T00:00:00Z"),
    });
  });

  it("a status of another source does not make this series stale", () => {
    const r = resolve(
      "2026-12-06T12:00:00Z",
      [series()],
      [status({ source: "other", status: "stale" })],
    );
    expect(r.available).toBe(true);
  });

  it("yesterday's series is never relabeled as today's", () => {
    const yesterday = series({
      validFrom: iso("2026-12-04T03:00:00Z"),
      validUntil: iso("2026-12-06T02:59:59Z"),
      points: [{ at: ms("2026-12-05T12:00:00Z"), heightM: 9 }],
    });
    const r = resolve("2026-12-06T12:00:00Z", [yesterday]);
    expect(r.available).toBe(false);
    expect("points" in r).toBe(false);
  });

  it("the newest fetch wins among covering series", () => {
    const older = series({ id: "a", fetchedAt: iso("2026-12-01T00:00:00Z") });
    const newer = series({
      id: "b",
      fetchedAt: iso("2026-12-05T00:00:00Z"),
      points: [{ at: ms("2026-12-06T12:00:00Z"), heightM: 7 }],
    });
    const r = resolve("2026-12-06T12:00:00Z", [older, newer]);
    expect(r.available && r.series.id).toBe("b");
  });

  it("validUntil is the earliest of day end, series end and the staleness horizon", () => {
    const r = resolve("2026-12-06T12:00:00Z", [series()]);
    expect(r.available && r.validUntil).toEqual(iso("2026-12-07T03:00:00Z"));
    const s = series({ fetchedAt: iso("2026-11-29T12:00:30Z") });
    const r2 = resolve("2026-12-06T12:00:00Z", [s]);
    expect(r2.available && r2.validUntil).toEqual(iso("2026-12-06T12:00:30Z"));
  });
});

describe("resolveTideDay: a published table", () => {
  const TABLE = { source: "marinha-chm-2027", stationId: "ilha-do-mosqueiro" };
  const point = (at: string, heightM: number) => ({ at: ms(at), heightM });
  const table = (over: Partial<Series> = {}) =>
    series({
      ...TABLE,
      fetchedAt: iso("2026-12-26T12:00:00Z"),
      validFrom: iso("2027-04-01T03:00:00Z"),
      validUntil: iso("2027-05-01T02:59:59Z"),
      points: [
        point("2027-04-01T06:40:00-03:00", 2.55),
        point("2027-04-01T12:06:00-03:00", 1.26),
        point("2027-04-01T18:57:00-03:00", 2.83),
        point("2027-04-02T01:38:00-03:00", 1.18),
      ],
      ...over,
    });
  const noon = "2027-04-01T12:00:00-03:00";

  it("holds until its last day, however long ago it was copied", () => {
    const r = resolve(noon, [table()], []);
    expect(r).toMatchObject({ available: true, localDate: "2027-04-01" });
    expect(r.available && r.validUntil).toEqual(iso("2027-04-02T03:00:00Z"));
    expect(resolve("2027-05-01T12:00:00-03:00", [table()], [])).toMatchObject({
      available: false,
      reason: "stale",
    });
  });

  it("gives any other source, or another station under its name, no such pass", () => {
    for (const other of [
      { source: "src" },
      { stationId: "st" },
      { source: "toString" },
    ]) {
      const r = resolve(noon, [table(other)], []);
      expect(r).toMatchObject({ available: false, reason: "stale" });
    }
  });

  it("carries the table's credit and says which tide is high and which is low", () => {
    const r = resolve(noon, [table()], []);
    if (!r.available) throw new Error("expected available");
    expect(r.table?.station).toBe("Ilha do Mosqueiro");
    expect(r.points.map((p) => p.turn)).toEqual(["high", "low", "high"]);
  });

  it("reads each tide against the nearest one, so a tide the table leaves out misleads nobody", () => {
    const points = [
      point("2027-04-01T01:00:00-03:00", 0.5),
      point("2027-04-01T07:00:00-03:00", 2.55),
      point("2027-04-01T19:20:00-03:00", 2.83),
      point("2027-04-02T01:20:00-03:00", 1.18),
    ];
    const r = resolve(noon, [table({ points })], []);
    expect(r.available && r.points.map((p) => p.turn)).toEqual([
      "low",
      "high",
      "high",
    ]);
  });

  it("names no turn it cannot know", () => {
    const alone = resolve(
      noon,
      [table({ points: table().points.slice(0, 1) })],
      [],
    );
    expect(alone.available && alone.points[0]?.turn).toBeUndefined();
  });

  it("leaves the samples of a curve as they were", () => {
    const r = resolve("2026-12-06T12:00:00Z", [series()]);
    if (!r.available) throw new Error("expected available");
    expect(r.table).toBeNull();
    expect(r.points.every((p) => !("turn" in p))).toBe(true);
  });
});

describe("parseSeries", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: "s1",
    destinationId: "never-copied",
    stationId: "st",
    source: "src",
    fetchedAt: iso("2026-12-05T12:00:00Z"),
    validFrom: iso("2026-12-01T03:00:00Z"),
    validUntil: iso("2026-12-31T03:00:00Z"),
    points: [
      { at: 1796540000000, height_m: 2.4 },
      { at: 1796560000000, height_m: 0.3 },
    ],
    ...over,
  });
  it("accepts a valid row and maps height_m", () => {
    const s = parseSeries(row());
    expect(s?.points).toEqual([
      { at: 1796540000000, heightM: 2.4 },
      { at: 1796560000000, heightM: 0.3 },
    ]);
    expect(s).not.toHaveProperty("destinationId");
  });
  it("rejects malformed rows", () => {
    const bad: unknown[] = [
      null,
      "x",
      row({ points: "nope" }),
      row({ points: [] }),
      row({
        points: [
          { at: 5, height_m: 1 },
          { at: 4, height_m: 1 },
        ],
      }),
      row({ points: [{ at: "2026-12-06T03:10", height_m: 1 }] }),
      row({ points: [{ at: 1796540000000, height_m: Number.NaN }] }),
      row({ validUntil: iso("2026-11-01T00:00:00Z") }),
      row({ validFrom: new Date(Number.NaN) }),
      row({ id: "" }),
      row({
        points: Array.from({ length: MAX_POINTS + 1 }, (_, i) => ({
          at: 1796540000000 + i,
          height_m: 1,
        })),
      }),
    ];
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    for (const b of bad) expect(parseSeries(b)).toBeNull();
  });
});
