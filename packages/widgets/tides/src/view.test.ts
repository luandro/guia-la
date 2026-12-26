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
  tableDay,
} from "./fixtures";
import {
  formatInstant,
  formatTableHeight,
  tideExtremes,
  toTidesView,
} from "./view";

const at = (iso: string) => new Date(iso);

describe("tide fixtures", () => {
  it.each([
    ["available day", availableDay],
    ["last series day", lastSeriesDay],
    ["published table day", tableDay],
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

  it("lists a published table's tides, first and last of the day included, and draws no curve", () => {
    const view = toTidesView(tableDay, at("2027-01-14T15:00:00Z"));
    expect(view).toMatchObject({
      kind: "table",
      localDate: "2027-01-14",
      checkedAt: SERIES.fetched_at,
      validUntil: "2027-01-15T03:00:00.000Z",
      table: { station: "Fixture Point", license: "CC0-1.0" },
      tides: [
        { localTime: "02:10", heightM: 3.4, turn: "high" },
        { localTime: "08:20", heightM: 0.55, turn: "low" },
        { localTime: "14:35", heightM: 3.2, turn: "high" },
        { localTime: "20:50", heightM: 0.6, turn: "low" },
      ],
    });
    expect(view).not.toHaveProperty("points");
  });

  it("stops showing yesterday's table once local midnight has passed", () => {
    expect(toTidesView(tableDay, at("2027-01-15T03:00:00Z"))).toMatchObject({
      kind: "unavailable",
      reason: "expired",
    });
  });

  it("writes a table's heights with the two decimals it prints", () => {
    expect(formatTableHeight(3.9, "pt-BR")).toBe("3,90");
    expect(formatTableHeight(0, "en")).toBe("0.00");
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

// Generated cases (SPEC: property tests around 21:00 local and the validity
// edges are required for tide code). A seeded generator keeps every run the
// same, so a failure names a reproducible instant.
function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = state;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

type Available = Extract<typeof availableDay, { ok: true }>;

function withBounds(
  metaValidUntil: string | null,
  seriesValidUntil: string,
): Available {
  const base = availableDay as Available;
  return {
    ...base,
    data: {
      ...base.data,
      series: { ...SERIES, valid_until: seriesValidUntil },
    } as Available["data"],
    meta: { ...base.meta, valid_until: metaValidUntil },
  };
}

describe("toTidesView around 21:00 local and the validity edges", () => {
  // 21:00 in Belem (UTC-3) on 2027-01-14 is 2027-01-15T00:00Z: the UTC date
  // flips while the local day does not (legacy #62).
  const nineLocal = Date.parse("2027-01-15T00:00:00Z");

  it("keeps the server's local day for any instant within 90 minutes of 21:00 local", () => {
    const random = seeded(62);
    for (let i = 0; i < 500; i++) {
      const offset = Math.round((random() * 2 - 1) * 90 * 60_000);
      const now = new Date(nineLocal + offset);
      const view = toTidesView(availableDay, now);
      expect(view.kind, now.toISOString()).toBe("curve");
      if (view.kind !== "curve") continue;
      expect(view.localDate, now.toISOString()).toBe("2027-01-14");
      expect(view.timezone).toBe("America/Belem");
    }
  });

  it("expires exactly at the earlier of the answer's and the series' end, whichever is set", () => {
    const random = seeded(4);
    const start = Date.parse("2027-01-14T12:00:00Z");
    const window = 24 * 60 * 60_000;
    for (let i = 0; i < 500; i++) {
      const series = start + Math.round(random() * window);
      const metaEnd =
        random() < 0.2 ? null : start + Math.round(random() * window);
      const end = metaEnd === null ? series : Math.min(metaEnd, series);
      const edge = random() < 0.5 ? end : (metaEnd ?? series);
      const nudge = [-1000, -1, 0, 1, 1000][Math.floor(random() * 5)] ?? 0;
      const now = edge + nudge;
      const result = withBounds(
        metaEnd === null ? null : new Date(metaEnd).toISOString(),
        new Date(series).toISOString(),
      );
      const view = toTidesView(result, new Date(now));
      const label = JSON.stringify({ metaEnd, series, now });
      if (now >= end) {
        expect(view.kind, label).toBe("unavailable");
        if (view.kind !== "unavailable") continue;
        expect(view.reason, label).toBe("expired");
        expect(Date.parse(view.unavailableAfter ?? ""), label).toBe(end);
        expect(view.localDate, label).toBe("2027-01-14");
      } else {
        expect(view.kind, label).toBe("curve");
        if (view.kind !== "curve") continue;
        expect(Date.parse(view.validUntil), label).toBe(end);
      }
    }
  });

  it("never decides availability from the series start: the server picks the day", () => {
    // The route only answers a day inside the series, so valid_from is the
    // server's edge. Around it the client shows the answer as sent and its
    // expiry still follows the ends alone, wherever the start falls.
    const random = seeded(3);
    const firstDayStart = Date.parse("2027-01-14T03:00:00Z"); // 00:00 local
    for (let i = 0; i < 500; i++) {
      const validFrom =
        firstDayStart + Math.round((random() * 2 - 1) * 60 * 60_000);
      const nudge = [-1000, -1, 0, 1, 1000][Math.floor(random() * 5)] ?? 0;
      const now = validFrom + nudge;
      const base = withBounds(
        "2027-01-15T03:00:00.000Z",
        "2027-01-16T02:59:59.000Z",
      );
      const result: Available = {
        ...base,
        data: {
          ...base.data,
          series: {
            ...SERIES,
            valid_until: "2027-01-16T02:59:59.000Z",
            valid_from: new Date(validFrom).toISOString(),
          },
        } as Available["data"],
      };
      const view = toTidesView(result, new Date(now));
      const label = JSON.stringify({ validFrom, now });
      expect(view.kind, label).toBe("curve");
      if (view.kind !== "curve") continue;
      expect(view.localDate, label).toBe("2027-01-14");
      expect(view.validUntil, label).toBe("2027-01-15T03:00:00.000Z");
    }
  });

  it("counts the series' last covered second as expired on purpose", () => {
    // series.valid_until is inclusive on the wire, and the server still serves
    // that instant. The client cannot tell a series end from a day end in
    // meta.valid_until (the day end must expire at its instant), so it treats
    // every end alike and gives up the last second: unavailable, never late.
    const view = toTidesView(lastSeriesDay, at(SERIES.valid_until));
    expect(view.kind).toBe("unavailable");
    if (view.kind === "unavailable") expect(view.reason).toBe("expired");
    expect(
      toTidesView(lastSeriesDay, new Date(Date.parse(SERIES.valid_until) - 1))
        .kind,
    ).toBe("curve");
  });
});
