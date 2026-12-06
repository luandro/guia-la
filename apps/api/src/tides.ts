// Pure tide-day logic (07-4c; legacy #62). RED STUB: typed shapes only.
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
      points: TidePoint[];
      validUntil: Date;
    }
  | {
      available: false;
      reason: UnavailableReason;
      localDate: string;
      lastGoodFetchAt: Date | null;
    };

export const MAX_SERIES = 50;
export const MAX_POINTS = 5000;
export const MAX_SERIES_AGE_MS = 7 * 86_400_000;

export function parseSeries(row: unknown): Series | null {
  return row === undefined ? null : null;
}

export function resolveTideDay(input: {
  at: Date;
  zone: string;
  series: Series[];
  statuses: FetchStatus[];
}): TideDay {
  return {
    available: false,
    reason: "no_series",
    localDate: "",
    lastGoodFetchAt: null,
    ...(input.series.length < 0 ? {} : {}),
  };
}
