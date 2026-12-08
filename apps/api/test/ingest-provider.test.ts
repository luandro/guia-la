// The tide provider boundary (07-9): the fixture adapter converts Belem local
// times to UTC instants without changing points, and validateSeries rejects
// everything the write path must never see.
import { describe, expect, it } from "vitest";

import { FixtureTideProvider } from "../src/ingest/fixture-provider";
import {
  MAX_POINTS,
  MAX_VALIDITY_MS,
  validateSeries,
} from "../src/ingest/provider";
import type { ProviderSeries, TideWindow } from "../src/ingest/provider";

const STATION = "Cotijuba synthetic station";
const DAY: TideWindow = {
  from: Date.parse("2026-12-31T03:00:00Z"),
  to: Date.parse("2027-01-01T03:00:00Z"),
};
const TWO_DAYS: TideWindow = {
  from: DAY.from,
  to: Date.parse("2027-01-02T03:00:00Z"),
};

const valid = (over: Partial<ProviderSeries> = {}): ProviderSeries => ({
  stationId: STATION,
  validFrom: DAY.from,
  validUntil: DAY.to - 1000,
  points: [
    { at: DAY.from + 1000, heightM: 1.5 },
    { at: DAY.from + 2000, heightM: 0.5 },
  ],
  ...over,
});

const seriesOf = async (window: TideWindow, stationId = STATION) => {
  const r = await new FixtureTideProvider().fetchSeries(stationId, window);
  if (!r.ok) return r;
  return { ok: true as const, series: r.series as ProviderSeries };
};

describe("fixture tide provider", () => {
  it('labels source "fixture" and converts Belem local to UTC', async () => {
    expect(new FixtureTideProvider().source).toBe("fixture");
    const r = await seriesOf(DAY);
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.series.points.map((p) => new Date(p.at).toISOString())).toEqual([
      "2026-12-31T06:10:00.000Z",
      "2026-12-31T12:25:00.000Z",
      "2026-12-31T18:40:00.000Z",
      "2027-01-01T00:30:00.000Z",
    ]);
  });

  it("fixture validity = the requested window bounds", async () => {
    const r = await seriesOf(TWO_DAYS);
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.series.validFrom).toBe(TWO_DAYS.from);
    expect(r.series.validUntil).toBe(TWO_DAYS.to - 1000);
    expect(new Date(r.series.validUntil).toISOString()).toBe(
      "2027-01-02T02:59:59.000Z",
    );
  });

  it("unknown station gives no_data, no points", async () => {
    expect(await seriesOf(DAY, "nowhere")).toEqual({
      ok: false,
      reason: "no_data",
    });
  });

  it("a window with no fixture point gives no_data", async () => {
    const empty = { from: DAY.from, to: DAY.from + 1000 };
    expect(await seriesOf(empty)).toEqual({ ok: false, reason: "no_data" });
  });
});

describe("validateSeries", () => {
  it("accepts a series inside the requested window unchanged", () => {
    const out = validateSeries(valid(), STATION, DAY);
    expect(out).toEqual({ ok: true, series: valid() });
  });

  const bad: [string, unknown][] = [
    ["not an object", 5],
    ["an extra key", { ...valid(), extra: 1 }],
    ["another station", valid({ stationId: "other" })],
    ["a negative instant", valid({ validFrom: -1 })],
    ["a fractional instant", valid({ validFrom: 1.5 })],
    ["a reversed window", valid({ validFrom: DAY.to, validUntil: DAY.from })],
    [
      "a window longer than MAX_VALIDITY_MS",
      valid({ validUntil: DAY.from + MAX_VALIDITY_MS + 1 }),
    ],
    [
      "a window that does not overlap the request",
      valid({ validFrom: DAY.to + 1, validUntil: DAY.to + 1000 }),
    ],
    [
      "a series starting before the request",
      valid({ validFrom: DAY.from - 1000 }),
    ],
    ["a series ending at the request's end", valid({ validUntil: DAY.to })],
    [
      "a point inside the series but outside the request",
      valid({
        validFrom: DAY.from - 1000,
        points: [{ at: DAY.from - 500, heightM: 1 }],
      }),
    ],
    ["empty points", valid({ points: [] })],
    [
      "more than MAX_POINTS points",
      valid({
        points: Array.from({ length: MAX_POINTS + 1 }, (_, i) => ({
          at: DAY.from + i + 1,
          heightM: 1,
        })),
      }),
    ],
    [
      "points not strictly increasing",
      valid({
        points: [
          { at: DAY.from + 2000, heightM: 1 },
          { at: DAY.from + 1000, heightM: 1 },
        ],
      }),
    ],
    [
      "a non-finite height",
      valid({ points: [{ at: DAY.from + 1000, heightM: Infinity }] }),
    ],
    [
      "a point outside the series window",
      valid({ points: [{ at: DAY.to + 5000, heightM: 1 }] }),
    ],
  ];
  for (const [name, raw] of bad) {
    it("rejects " + name, () => {
      expect(validateSeries(raw, STATION, DAY)).toEqual({ ok: false });
    });
  }
});
