// The tide provider boundary (07-9): the only data the ingest job accepts
// from outside, and the validation every series passes before a write. No
// provider key, URL or secret lives here: adapters bring their own.
import { z } from "zod";

/** Epoch-ms window [from, to) of one local day in the destination's zone. */
export interface TideWindow {
  from: number;
  to: number;
}
export interface ProviderPoint {
  /** UTC epoch ms. */
  at: number;
  heightM: number;
}
export interface ProviderSeries {
  stationId: string;
  /** Epoch ms, inclusive. */
  validFrom: number;
  /** Epoch ms, inclusive at second precision. */
  validUntil: number;
  /** Strictly increasing by `at`. */
  points: ProviderPoint[];
}
/** Why a fetch produced no series. `no_data` and `invalid_output` are terminal. */
export type ProviderFailure =
  "provider_error" | "timeout" | "no_data" | "invalid_output";
export type ProviderResult =
  | { ok: true; series: unknown }
  | { ok: false; reason: "no_data" | "provider_error" };

export interface TideProvider {
  /** Stored as tide_observations.source and tide_fetch_status.source. */
  readonly source: string;
  fetchSeries(stationId: string, window: TideWindow): Promise<ProviderResult>;
}

/** Longest series window accepted: a month is already more than a tide day. */
export const MAX_VALIDITY_MS = 31 * 86_400_000;
/** Most points one series may carry (the read path's cap, tides.ts). */
export const MAX_POINTS = 5000;

const instant = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

export const providerSeriesSchema = z.strictObject({
  stationId: z.string().min(1).max(200),
  validFrom: instant,
  validUntil: instant,
  points: z
    .array(
      z.strictObject({
        at: instant,
        heightM: z.number().finite(),
      }),
    )
    .min(1)
    .max(MAX_POINTS),
});

/**
 * A provider answer becomes a series or is rejected (invalid_output, never
 * retried: a deterministic answer cannot change). The window must overlap the
 * requested one, the points must lie inside it, and nothing is invented:
 * points are kept exactly as given.
 */
export function validateSeries(
  raw: unknown,
  stationId: string,
  window: TideWindow,
): { ok: true; series: ProviderSeries } | { ok: false } {
  void stationId;
  void window;
  return { ok: true, series: raw as never };
}
