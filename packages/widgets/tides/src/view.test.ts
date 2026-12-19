import { tideResponseSchema } from "@guia-la/contracts";
import { describe, expect, it } from "vitest";

import {
  afterSeriesEnd,
  availableDay,
  FIXTURE_SOURCE,
  FIXTURE_STATION,
  lastSeriesDay,
  networkFailure,
  noSeries,
  providerFailed,
  SERIES,
  serverFailure,
  seriesInvalid,
} from "./fixtures";
import { formatInstant, tideExtremes, toTidesView } from "./view";

const at = (iso: string) => new Date(iso);

describe("tide fixtures", () => {
  it.each([
    ["available day", availableDay],
    ["last series day", lastSeriesDay],
    ["after series end", afterSeriesEnd],
    ["provider failed", providerFailed],
    ["no series", noSeries],
    ["series invalid", seriesInvalid],
  ])("%s has the exact wire shape of the tide route", (_name, result) => {
    if (!result.ok) throw new Error("fixture is a success");
    const parsed = tideResponseSchema.safeParse({
      data: result.data,
      meta: result.meta,
    });
    expect(parsed.success, JSON.stringify(parsed.error?.issues)).toBe(true);
  });
});

describe("toTidesView", () => {
  it("shows the curve with its source, station and checked-at inside the answer's validity", () => {
    const view = toTidesView(availableDay, at("2027-01-14T15:00:00Z"));
    expect(view).toMatchObject({
      kind: "curve",
      localDate: "2027-01-14",
      timezone: "America/Belem",
      source: FIXTURE_SOURCE,
      stationId: FIXTURE_STATION,
      checkedAt: SERIES.fetched_at,
      validUntil: "2027-01-15T03:00:00.000Z",
    });
    if (view.kind !== "curve") throw new Error("expected a curve");
    expect(view.points).toHaveLength(24);
    expect(view.points[0]).toEqual({ localTime: "00:00", heightM: 2.35 });
  });

  it("stops showing a cached curve once local midnight has passed (legacy #62)", () => {
    const view = toTidesView(availableDay, at("2027-01-15T03:00:01Z"));
    expect(view).toEqual({
      kind: "unavailable",
      reason: "expired",
      localDate: "2027-01-14",
      timezone: "America/Belem",
      lastGoodFetchAt: SERIES.fetched_at,
      unavailableAfter: "2027-01-15T03:00:00.000Z",
    });
    expect(view).not.toHaveProperty("points");
  });

  it("treats the validity instant itself as expired, never one second of stale curve", () => {
    expect(toTidesView(availableDay, at("2027-01-15T03:00:00Z")).kind).toBe(
      "unavailable",
    );
    expect(toTidesView(availableDay, at("2027-01-15T02:59:59Z")).kind).toBe(
      "curve",
    );
  });

  it("names the series end when a series that ends mid-month runs out", () => {
    const view = toTidesView(lastSeriesDay, at("2027-01-16T03:00:00Z"));
    expect(view).toMatchObject({
      kind: "unavailable",
      reason: "expired",
      unavailableAfter: SERIES.valid_until,
    });
  });

  it("uses the earlier of the answer's and the series' end when they disagree", () => {
    if (!availableDay.ok) throw new Error("fixture is a success");
    const drifted = {
      ...availableDay,
      meta: { ...availableDay.meta, valid_until: "2027-02-01T00:00:00.000Z" },
      data: {
        ...availableDay.data,
        series: { ...SERIES, valid_until: "2027-01-14T20:00:00.000Z" },
      },
    };
    const view = toTidesView(drifted, at("2027-01-14T21:00:00Z"));
    expect(view).toMatchObject({
      kind: "unavailable",
      unavailableAfter: "2027-01-14T20:00:00.000Z",
    });
  });

  it("still expires on the series end when the answer carries no validity", () => {
    if (!availableDay.ok) throw new Error("fixture is a success");
    const open = {
      ...availableDay,
      meta: { ...availableDay.meta, valid_until: null },
    };
    expect(toTidesView(open, at("2027-01-16T03:00:00Z")).kind).toBe(
      "unavailable",
    );
  });

  it.each([
    ["stale", afterSeriesEnd, SERIES.fetched_at],
    ["provider_failed", providerFailed, SERIES.fetched_at],
    ["no_series", noSeries, null],
    ["series_invalid", seriesInvalid, SERIES.fetched_at],
  ] as const)(
    "passes the server's %s reason through with no values",
    (reason, result, lastGood) => {
      const view = toTidesView(result, at("2027-01-16T12:00:05Z"));
      expect(view).toEqual({
        kind: "unavailable",
        reason,
        localDate: "2027-01-16",
        timezone: "America/Belem",
        lastGoodFetchAt: lastGood,
        unavailableAfter: null,
      });
    },
  );

  it.each([
    ["unreachable API", networkFailure],
    ["server error", serverFailure],
  ])("turns an %s into a retryable error, never a curve", (_name, result) => {
    expect(toTidesView(result, at("2027-01-14T15:00:00Z"))).toEqual({
      kind: "error",
    });
  });
});

describe("tideExtremes", () => {
  it("finds the two highs and two lows of a semi-diurnal day in time order", () => {
    if (!availableDay.ok || !availableDay.data.data_available) {
      throw new Error("fixture has points");
    }
    const points = availableDay.data.points.map((p) => ({
      localTime: p.local_time,
      heightM: p.height_m,
    }));
    expect(tideExtremes(points).map((e) => [e.type, e.localTime])).toEqual([
      ["high", "02:00"],
      ["low", "09:00"],
      ["high", "15:00"],
      ["low", "21:00"],
    ]);
  });

  it("returns nothing for a flat or too short series", () => {
    expect(tideExtremes([])).toEqual([]);
    expect(
      tideExtremes([
        { localTime: "00:00", heightM: 1 },
        { localTime: "01:00", heightM: 1 },
        { localTime: "02:00", heightM: 1 },
      ]),
    ).toEqual([]);
  });
});

describe("formatInstant", () => {
  it("formats in the destination's zone, not the device's", () => {
    const text = formatInstant(SERIES.valid_until, "America/Belem", "en-US");
    expect(text).toContain("Jan 15, 2027");
    expect(text).toContain("11:59");
  });
});
