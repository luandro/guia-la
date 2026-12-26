// Pure tide-day logic (07-4c; legacy #62). No database, no clock: the caller
// passes the instant and the destination's IANA zone. The day is the LOCAL
// calendar day in that zone, [local midnight, next local midnight), never the
// UTC date. Nothing is invented: when no series honestly covers the day the
// answer says why and carries no points.
import { tideTableOf, type TideTable } from "@guia-la/contracts";
import { z } from "zod";

import {
  endOfLocalDay,
  localParts,
  nextLocalDateChange,
  startOfLocalDay,
} from "./boats";

export interface TidePoint {
  /** UTC epoch ms. */
  at: number;
  heightM: number;
}
/** A point of a published table: a high or a low, unless nothing tells which. */
export interface TurnPoint extends TidePoint {
  turn?: "high" | "low";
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
export type UnavailableReason =
  "no_series" | "stale" | "provider_failed" | "series_invalid";
export type TideDay =
  | {
      available: true;
      localDate: string;
      series: Series;
      /** The published table the series was copied from, if it was. */
      table: TideTable | null;
      /** Only the points inside the local day, ascending. */
      points: TurnPoint[];
      /** The answer stops being true at this instant. */
      validUntil: Date;
    }
  | {
      available: false;
      reason: UnavailableReason;
      localDate: string;
      lastGoodFetchAt: Date | null;
    };

/** Points this far outside the day's instants are still checked by date key. */
const DAY_MARGIN_MS = 3 * 3_600_000;
/** Most points one series row may carry; more is a malformed row. */
export const MAX_POINTS = 5000;
/**
 * A series fetched longer ago than this is stale even if its window still
 * covers the day and the fetch status says ok. A published table is no feed
 * and holds until its window ends (packages/contracts tide-tables.ts).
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
 * Whether a table's point is a high or a low: the side of the tide nearest in
 * time it is on. Not of both its neighbours, because a table can leave a tide
 * out, and its two highs then stand side by side.
 */
function turnOf(points: TidePoint[], point: TidePoint): TurnPoint["turn"] {
  const i = points.indexOf(point);
  const [nearest] = [points[i - 1], points[i + 1]]
    .filter((p) => p !== undefined)
    .sort((a, b) => Math.abs(a.at - point.at) - Math.abs(b.at - point.at));
  if (nearest === undefined || nearest.heightM === point.heightM) {
    return undefined;
  }
  return point.heightM > nearest.heightM ? "high" : "low";
}

/**
 * What can honestly be said about the destination's local day at an instant.
 *
 * - Rows fetched after the instant are ignored (a clock-skewed or future row
 *   never ranks).
 * - Covering: the window holds the day (`valid_from <=` day start and
 *   `valid_until >= ` day end - 1000 ms: valid_until is inclusive at second
 *   precision). Only the NEWEST covering fetch is a candidate; it is never
 *   replaced by an older one.
 * - The newest covering series answers only if its fetch status (looked up
 *   by its own source) is not 'failed' (provider_failed), not 'stale', it is
 *   not older than MAX_SERIES_AGE_MS (stale; a published table has no such
 *   limit), and it has points on the local DATE (stale otherwise).
 * - With nothing covering: a failed status of an involved source is
 *   provider_failed; malformed rows only is series_invalid; a series that
 *   started before the day ended but does not cover it (ended before, ended
 *   inside, or starts inside the day: a partial day) or a 'stale' status is
 *   stale; else no_series. Diagnostics use only the statuses of the sources
 *   of the series involved (all statuses when there are none).
 * - A malformed newest covering row (the route passes `newestMalformed`) is
 *   series_invalid whatever any fetch status says, including its own: a row
 *   that was read but is unusable is a data fault, not a provider one.
 * Points are chosen by their local DATE KEY in the zone, not by an instant
 * range: a day around a repeated hour is not one run of instants.
 */
export function resolveTideDay(input: {
  at: Date;
  zone: string;
  series: Series[];
  statuses: FetchStatus[];
  /** Rows read but unusable (malformed); only matters when no series parsed. */
  malformed?: number;
  /** The newest covering row was read and is malformed: series_invalid. */
  newestMalformed?: boolean;
  /** Sources of the malformed rows: their statuses still count in the fallback. */
  malformedSources?: string[];
}): TideDay {
  const { at, zone, statuses } = input;
  const localDate = localParts(at, zone).date;
  const dayStart = startOfLocalDay(at, zone).getTime();
  const dayEnd = endOfLocalDay(at, zone).getTime();
  const eligible = input.series.filter(
    (s) => s.fetchedAt.getTime() <= at.getTime(),
  );
  const sources = new Set([
    ...eligible.map((s) => s.source),
    ...(input.malformedSources ?? []),
  ]);
  const scoped =
    sources.size > 0 ? statuses.filter((s) => sources.has(s.source)) : statuses;
  const statusLastGood = latest(scoped.map((s) => s.lastSuccessAt));
  const unavailable = (
    reason: UnavailableReason,
    lastGoodFetchAt: Date | null,
  ): TideDay => ({ available: false, reason, localDate, lastGoodFetchAt });

  // A malformed newest covering row is a data fault, not a provider one: it
  // answers series_invalid whatever the fetch status of any source says.
  if (input.newestMalformed === true) {
    return unavailable("series_invalid", statusLastGood);
  }

  const newest = eligible
    .filter(
      (s) =>
        s.validFrom.getTime() <= dayStart &&
        s.validUntil.getTime() >= dayEnd - 1000 &&
        // A window that has already expired at the answer instant is never a
        // candidate, even when it still covers the day by the second rule.
        s.validUntil.getTime() >= at.getTime(),
    )
    .sort(
      (a, b) =>
        b.fetchedAt.getTime() - a.fetchedAt.getTime() ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )[0];

  if (newest !== undefined) {
    const status = scoped.find((s) => s.source === newest.source);
    if (status?.status === "failed") {
      return unavailable("provider_failed", status.lastSuccessAt);
    }
    const table = tideTableOf(newest);
    const horizon =
      table === null
        ? newest.fetchedAt.getTime() + MAX_SERIES_AGE_MS
        : Number.POSITIVE_INFINITY;
    const lastGood = status?.lastSuccessAt ?? newest.fetchedAt;
    if (status?.status === "stale" || at.getTime() > horizon) {
      return unavailable("stale", lastGood);
    }
    const points = newest.points
      .filter(
        (p) =>
          p.at >= dayStart - DAY_MARGIN_MS && p.at < dayEnd + DAY_MARGIN_MS,
      )
      .filter((p) => localParts(new Date(p.at), zone).date === localDate)
      .sort((a, b) => a.at - b.at);
    if (points.length === 0) return unavailable("stale", lastGood);
    return {
      available: true,
      localDate,
      series: newest,
      table,
      points:
        table === null
          ? points
          : points.map((p) => ({ ...p, turn: turnOf(newest.points, p) })),
      validUntil: new Date(
        Math.min(
          nextLocalDateChange(at, zone).getTime(),
          newest.validUntil.getTime(),
          horizon,
        ),
      ),
    };
  }

  if (scoped.some((s) => s.status === "failed")) {
    return unavailable("provider_failed", statusLastGood);
  }
  if ((input.malformed ?? 0) > 0 && eligible.length === 0) {
    return unavailable("series_invalid", statusLastGood);
  }
  const touched = eligible.filter((s) => s.validFrom.getTime() < dayEnd);
  if (touched.length > 0 || scoped.some((s) => s.status === "stale")) {
    return unavailable(
      "stale",
      statusLastGood ?? latest(touched.map((s) => s.fetchedAt)),
    );
  }
  return unavailable("no_series", statusLastGood);
}
