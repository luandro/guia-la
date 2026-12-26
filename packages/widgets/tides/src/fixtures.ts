// Synthetic tide responses for tests and stories (fixture rules 1-4 of the
// Phase 08 plan). Nothing here is a real prediction or a copy of the legacy
// OCA table: the curve is a cosine, the source name says it is synthetic,
// and every payload has the exact wire shape of GET /v1/destinations/:slug/
// tides so it can be parsed by the contract schema. Not exported from the
// package entry, so it never reaches an app bundle.
import type { ApiResult } from "@guia-la/api-client";
import type { TideData } from "@guia-la/contracts";

export const FIXTURE_SOURCE = "Synthetic fixture tide table (not real data)";
export const FIXTURE_STATION = "fixture-cotijuba-01";
export const FIXTURE_ZONE = "America/Belem";

/** The fixture series covers 2027-01-01 to the end of 2027-01-15 local: it ends mid-month. */
export const SERIES = {
  fetched_at: "2027-01-10T12:00:00.000Z",
  valid_from: "2027-01-01T03:00:00.000Z",
  valid_until: "2027-01-16T02:59:59.000Z",
} as const;

const BELEM_OFFSET_HOURS = 3;

/** Hourly synthetic points for one local day (America/Belem is UTC-3, no DST). */
export function fixturePoints(localDate: string) {
  const [year, month, day] = localDate.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  return Array.from({ length: 24 }, (_, hour) => {
    const at = new Date(
      Date.UTC(year, month - 1, day, hour + BELEM_OFFSET_HOURS),
    );
    const height = 1.8 + 1.4 * Math.cos((2 * Math.PI * (hour - 2.3)) / 12.42);
    return {
      at: at.toISOString(),
      local_time: `${String(hour).padStart(2, "0")}:00`,
      height_m: Math.round(height * 100) / 100,
    };
  });
}

type Meta = Extract<ApiResult<TideData>, { ok: true }>["meta"];

function meta(generatedAt: string, validUntil: string): Meta {
  return {
    destination: "cotijuba",
    locale: "pt-BR",
    fallback: false,
    generated_at: generatedAt,
    source: "d1",
    valid_until: validUntil,
    cache: "public-short",
  };
}

/** A day inside the series: the answer is valid until the next local midnight. */
export const availableDay: ApiResult<TideData> = {
  ok: true,
  data: {
    data_available: true,
    timezone: FIXTURE_ZONE,
    local_date: "2027-01-14",
    source: FIXTURE_SOURCE,
    station_id: FIXTURE_STATION,
    series: { ...SERIES },
    points: fixturePoints("2027-01-14"),
  },
  meta: meta("2027-01-14T12:00:00.000Z", "2027-01-15T03:00:00.000Z"),
};

/** The last day the series covers: the answer ends with the series, mid-month. */
export const lastSeriesDay: ApiResult<TideData> = {
  ok: true,
  data: {
    data_available: true,
    timezone: FIXTURE_ZONE,
    local_date: "2027-01-15",
    source: FIXTURE_SOURCE,
    station_id: FIXTURE_STATION,
    series: { ...SERIES },
    points: fixturePoints("2027-01-15"),
  },
  meta: meta("2027-01-15T12:00:00.000Z", SERIES.valid_until),
};

/** A published table's day: highs and lows alone, with the table's credit. */
export const tableDay: ApiResult<TideData> = {
  ok: true,
  data: {
    data_available: true,
    timezone: FIXTURE_ZONE,
    local_date: "2027-01-14",
    source: "fixture-table",
    station_id: "fixture-table-station",
    series: { ...SERIES },
    table: {
      station: "Fixture Point",
      publisher: "Synthetic tide office (not real data)",
      url: "https://example.invalid/tide-tables",
      license: "CC0-1.0",
      license_url: "https://example.invalid/license",
    },
    points: [
      ["02:10", 3.4, "high"],
      ["08:20", 0.55, "low"],
      ["14:35", 3.2, "high"],
      ["20:50", 0.6, "low"],
    ].map(([time, height, turn]) => ({
      at: new Date(`2027-01-14T${time}:00-03:00`).toISOString(),
      local_time: time as string,
      height_m: height as number,
      turn: turn as "high" | "low",
    })),
  },
  meta: meta("2027-01-14T12:00:00.000Z", "2027-01-15T03:00:00.000Z"),
};

function unavailable(
  reason: "no_series" | "stale" | "provider_failed" | "series_invalid",
  lastGood: string | null,
): ApiResult<TideData> {
  return {
    ok: true,
    data: {
      data_available: false,
      reason,
      timezone: FIXTURE_ZONE,
      local_date: "2027-01-16",
      last_good_fetch_at: lastGood,
    },
    meta: meta("2027-01-16T12:00:00.000Z", "2027-01-16T12:00:15.000Z"),
  };
}

/** The day after the series ends: the server says why and sends no points. */
export const afterSeriesEnd = unavailable("stale", SERIES.fetched_at);
/** The matching station's last fetch failed. */
export const providerFailed = unavailable("provider_failed", SERIES.fetched_at);
export const noSeries = unavailable("no_series", null);
export const seriesInvalid = unavailable("series_invalid", SERIES.fetched_at);

/** What the client returns when the request never reached the API. */
export const networkFailure: ApiResult<TideData> = {
  ok: false,
  status: 0,
  error: {
    code: "internal_error",
    reason: "internal_error",
    message: "network error",
    requestId: "unknown",
  },
};

export const serverFailure: ApiResult<TideData> = {
  ok: false,
  status: 503,
  error: {
    code: "internal_error",
    reason: "internal_error",
    message: "Internal error",
    requestId: "fixture-request",
  },
};
