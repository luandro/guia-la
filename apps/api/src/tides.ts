// Pure tide-day logic (07-4c; legacy #62). No database, no clock: the caller
// passes the instant and the destination's IANA zone. The day is the LOCAL
// calendar day in that zone, [local midnight, next local midnight), never the
// UTC date. Nothing is invented: when no series honestly covers the day the
// answer says why and carries no points.
import { z } from "zod";

import { endOfLocalDay, localParts, startOfLocalDay } from "./boats";

export interface TidePoint {
  /** UTC epoch ms. */
  at: number;
  heightM: number;
}
export interface Series {
  id: string;
  stationId: string;
  source: string;
  fetchedAt: Date;
  validFrom: Date;
  validUntil: Date;
  points: TidePoint[];
}
export interface FetchStatus {
  source: string;
  status: "ok" | "failed" | "stale";
  lastSuccessAt: Date | null;
}
export type UnavailableReason = "no_series" | "stale" | "provider_failed";
export type TideDay =
  | {
      available: true;
      localDate: string;
      series: Series;
      /** Only the points inside the local day, ascending. */
      points: TidePoint[];
      /** The answer stops being true at this instant. */
      validUntil: Date;
    }
  | {
      available: false;
      reason: UnavailableReason;
      localDate: string;
      lastGoodFetchAt: Date | null;
    };

/** Most series rows read for one local day; more is a fail-closed answer. */
export const MAX_SERIES = 50;
/** Most points one series row may carry; more is a malformed row. */
export const MAX_POINTS = 5000;
/**
 * A series fetched longer ago than this is stale even if its window still
 * covers the day and the fetch status says ok.
 */
export const MAX_SERIES_AGE_MS = 7 * 86_400_000;

/**
 * Same rule as tidePointsSchema in packages/db (UTC epoch-ms instants,
 * strictly increasing, finite heights). A copy, because @guia-la/db exports
 * no validators (its index and export map are pinned by tests); the test
 * "agrees with the database schema" keeps the two from drifting.
 */
export const tidePointsSchema = z
  .array(
    z.object({
      at: z.number().int().positive(),
      height_m: z.number().finite(),
    }),
  )
  .min(1)
  .refine(
    (pts) => pts.every((p, i) => i === 0 || p.at > (pts[i - 1]?.at ?? 0)),
    "points must be strictly increasing in time",
  );

const rowSchema = z
  .object({
    id: z.string().min(1),
    stationId: z.string().min(1),
    source: z.string().min(1),
    fetchedAt: z.date(),
    validFrom: z.date(),
    validUntil: z.date(),
    points: tidePointsSchema,
  })
  .refine((s) => s.validUntil >= s.validFrom, { message: "window reversed" });

/**
 * A stored row becomes a Series or null. Null means malformed (the database
 * checks only that points is a non-empty array of objects): never served.
 */
export function parseSeries(row: unknown): Series | null {
  if (typeof row !== "object" || row === null) return null;
  const r = row as Record<string, unknown>;
  if (Array.isArray(r.points) && r.points.length > MAX_POINTS) return null;
  const parsed = rowSchema.safeParse({
    id: r.id,
    stationId: r.stationId,
    source: r.source,
    fetchedAt: r.fetchedAt,
    validFrom: r.validFrom,
    validUntil: r.validUntil,
    points: r.points,
  });
  if (!parsed.success) return null;
  const d = parsed.data;
  return {
    id: d.id,
    stationId: d.stationId,
    source: d.source,
    fetchedAt: d.fetchedAt,
    validFrom: d.validFrom,
    validUntil: d.validUntil,
    points: d.points.map((p) => ({ at: p.at, heightM: p.height_m })),
  };
}

const latest = (dates: (Date | null | undefined)[]): Date | null => {
  let best: Date | null = null;
  for (const d of dates) {
    if (d != null && (best === null || d > best)) best = d;
  }
  return best;
};

/**
 * What can honestly be said about the destination's local day at an instant.
 *
 * - Covering: the series window holds the whole local day AND at least one
 *   point falls inside the day. The newest fetch wins.
 * - A covering series is stale when its fetch status is 'stale' or it was
 *   fetched more than MAX_SERIES_AGE_MS ago. A failed latest fetch does not
 *   hide a covering series: its points are real and its window is its own bound.
 * - With nothing covering: a failed fetch status is provider_failed; else a
 *   series whose window ended before or inside the day (or a 'stale' status)
 *   is stale; else no_series.
 * The last good fetch comes from the fetch status; a stale series with no
 * status row falls back to its own recorded fetched_at.
 */
export function resolveTideDay(input: {
  at: Date;
  zone: string;
  series: Series[];
  statuses: FetchStatus[];
  /** Rows read but unusable (malformed); only matters when no series parsed. */
  malformed?: number;
}): TideDay {
  const { at, zone, series, statuses } = input;
  const localDate = localParts(at, zone).date;
  const dayStart = startOfLocalDay(at, zone).getTime();
  const dayEnd = endOfLocalDay(at, zone).getTime();
  const statusLastGood = latest(statuses.map((s) => s.lastSuccessAt));
  const unavailable = (
    reason: UnavailableReason,
    lastGoodFetchAt: Date | null,
  ): TideDay => ({ available: false, reason, localDate, lastGoodFetchAt });

  const inDay = (s: Series) =>
    s.points
      .filter((p) => p.at >= dayStart && p.at < dayEnd)
      .sort((a, b) => a.at - b.at);
  const covering = series
    .filter(
      (s) =>
        s.validFrom.getTime() <= dayStart &&
        s.validUntil.getTime() >= dayEnd - 1 &&
        inDay(s).length > 0,
    )
    .sort(
      (a, b) =>
        b.fetchedAt.getTime() - a.fetchedAt.getTime() ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )[0];

  if (covering !== undefined) {
    const status = statuses.find((s) => s.source === covering.source);
    const horizon = covering.fetchedAt.getTime() + MAX_SERIES_AGE_MS;
    if (status?.status === "stale" || at.getTime() > horizon) {
      return unavailable("stale", status?.lastSuccessAt ?? covering.fetchedAt);
    }
    return {
      available: true,
      localDate,
      series: covering,
      points: inDay(covering),
      validUntil: new Date(
        Math.min(dayEnd, covering.validUntil.getTime(), horizon),
      ),
    };
  }

  if (statuses.some((s) => s.status === "failed")) {
    return unavailable("provider_failed", statusLastGood);
  }
  const ended = series.filter(
    (s) =>
      s.validFrom.getTime() < dayEnd && s.validUntil.getTime() < dayEnd - 1,
  );
  if (ended.length > 0 || statuses.some((s) => s.status === "stale")) {
    return unavailable(
      "stale",
      statusLastGood ?? latest(ended.map((s) => s.fetchedAt)),
    );
  }
  return unavailable("no_series", statusLastGood);
}
