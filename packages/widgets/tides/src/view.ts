// Pure mapping from a tide API result to what the screen may honestly show
// (08-4a; legacy #62). The server picks the local day, the points and the
// answer's validity; the client only compares the current instant with the
// instants the answer carries, so a cached curve is never shown past its end.
// No date arithmetic on the device clock, and never a fallback value.
import type { ApiResult } from "@guia-la/api-client";
import type { TideData, TideTable } from "@guia-la/contracts";

export type TidePointView = { localTime: string; heightM: number };
export type TideExtreme = TidePointView & { type: "high" | "low" };
/** A tide of a published table; the turn is null when nothing tells it. */
export type TableTide = TidePointView & { turn: "high" | "low" | null };

/** The server's reasons, plus `expired` for an answer the client holds past its validity. */
export type TideUnavailableReason =
  "no_series" | "stale" | "provider_failed" | "series_invalid" | "expired";

export type TidesView =
  | { kind: "loading" }
  | { kind: "error" }
  | {
      kind: "curve";
      localDate: string;
      timezone: string;
      source: string;
      stationId: string;
      /** When the series was fetched from its source. */
      checkedAt: string;
      /** The instant this answer stops being true. */
      validUntil: string;
      points: TidePointView[];
      extremes: TideExtreme[];
    }
  | {
      /** Highs and lows alone: no height between two of them is known. */
      kind: "table";
      localDate: string;
      timezone: string;
      table: TideTable;
      checkedAt: string;
      validUntil: string;
      tides: TableTide[];
    }
  | {
      kind: "unavailable";
      reason: TideUnavailableReason;
      localDate: string;
      timezone: string;
      lastGoodFetchAt: string | null;
      /** Set only for `expired`: the instant after which the curve no longer holds. */
      unavailableAfter: string | null;
    };

const earliest = (instants: (string | null)[]): string | null => {
  let best: string | null = null;
  for (const value of instants) {
    if (value === null) continue;
    if (best === null || Date.parse(value) < Date.parse(best)) best = value;
  }
  return best;
};

export function toTidesView(result: ApiResult<TideData>, now: Date): TidesView {
  if (!result.ok) return { kind: "error" };
  const data = result.data;
  if (!data.data_available) {
    return {
      kind: "unavailable",
      reason: data.reason,
      localDate: data.local_date,
      timezone: data.timezone,
      lastGoodFetchAt: data.last_good_fetch_at,
      unavailableAfter: null,
    };
  }
  // The answer ends at the earlier of its own validity (next local midnight,
  // series end or staleness horizon) and the series end. The end instant
  // itself already counts as expired: a curve is never shown a second late.
  // series.valid_until is inclusive on the wire, but meta.valid_until does not
  // say whether it is a day end (which must expire at its instant) or a
  // series end, so every end is treated alike and the series' last covered
  // second shows as unavailable. That costs one second and is never wrong.
  const end = earliest([result.meta.valid_until, data.series.valid_until]);
  if (end !== null && now.getTime() >= Date.parse(end)) {
    return {
      kind: "unavailable",
      reason: "expired",
      localDate: data.local_date,
      timezone: data.timezone,
      lastGoodFetchAt: data.series.fetched_at,
      unavailableAfter: end,
    };
  }
  if (data.table !== undefined) {
    return {
      kind: "table",
      localDate: data.local_date,
      timezone: data.timezone,
      table: data.table,
      checkedAt: data.series.fetched_at,
      validUntil: end ?? data.series.valid_until,
      tides: data.points.map((p) => ({
        localTime: p.local_time,
        heightM: p.height_m,
        turn: p.turn ?? null,
      })),
    };
  }
  const points = data.points.map((p) => ({
    localTime: p.local_time,
    heightM: p.height_m,
  }));
  return {
    kind: "curve",
    localDate: data.local_date,
    timezone: data.timezone,
    source: data.source,
    stationId: data.station_id,
    checkedAt: data.series.fetched_at,
    validUntil: end ?? data.series.valid_until,
    points,
    extremes: tideExtremes(points),
  };
}

/**
 * The turning points among the day's samples, in time order. A sample is a
 * high when it is above its previous distinct neighbour and above its
 * next one (and the reverse for a low), so a two-sample plateau counts once.
 * The first and last samples are never extremes: the day may continue to rise.
 */
export function tideExtremes(points: TidePointView[]): TideExtreme[] {
  const out: TideExtreme[] = [];
  for (let i = 1; i < points.length - 1; i++) {
    const current = points[i];
    const next = points[i + 1];
    if (current === undefined || next === undefined) continue;
    let j = i - 1;
    while (j >= 0 && points[j]?.heightM === current.heightM) j--;
    const previous = points[j];
    if (previous === undefined) continue;
    if (current.heightM > previous.heightM && current.heightM > next.heightM) {
      out.push({ ...current, type: "high" });
    } else if (
      current.heightM < previous.heightM &&
      current.heightM < next.heightM
    ) {
      out.push({ ...current, type: "low" });
    }
  }
  return out;
}

/** An instant as a date and time in the destination's zone (display only). */
export function formatInstant(
  iso: string,
  timeZone: string,
  locale?: string,
): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

/** The day an instant falls on in the destination's zone (display only). */
export function formatDay(
  iso: string,
  timeZone: string,
  locale?: string,
): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    dateStyle: "medium",
  }).format(new Date(iso));
}

/** A height in metres with at most two decimals, in the reader's number format. */
export function formatHeight(heightM: number, locale?: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(
    heightM,
  );
}

/** A published height, with the two decimals it is printed with. */
export function formatTableHeight(heightM: number, locale?: string): string {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(heightM);
}

/** The destination's local calendar day (YYYY-MM-DD) as a date, with no zone shift. */
export function formatLocalDate(localDate: string, locale?: string): string {
  const [year, month, day] = localDate.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    dateStyle: "medium",
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}
