import { z } from "zod";

import { slugSchema } from "./destination";
import { successEnvelopeSchema } from "./envelope";
import { tideTableSchema } from "./tide-tables";

export const tideParamsSchema = z.strictObject({ slug: slugSchema });

/**
 * No query keys at all: the local day always comes from the server clock and
 * the destination's zone, so there is nothing to ask for (an unknown key,
 * including `day` or `at`, is a 400).
 */
export const tideQuerySchema = z.strictObject({});

export const tidePointSchema = z.strictObject({
  /** The absolute instant of the point (UTC). */
  at: z.iso.datetime(),
  /** The same instant as a wall time in the destination's zone. */
  local_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  height_m: z.number().finite(),
  /** Set on the points of a published table (`table`), never on samples. */
  turn: z.enum(["high", "low"]).optional(),
});
export type TidePointPayload = z.infer<typeof tidePointSchema>;

/**
 * Honest states (legacy #62). The unavailable payload has no `points` key at
 * all: it never carries a value, a placeholder or another day's point.
 */
export const tideDataSchema = z.discriminatedUnion("data_available", [
  z.strictObject({
    data_available: z.literal(true),
    timezone: z.string().min(1),
    /** The destination's local calendar day the points belong to. */
    local_date: z.iso.date(),
    source: z.string().min(1),
    station_id: z.string().min(1),
    /** The series the points came from. */
    series: z.strictObject({
      fetched_at: z.iso.datetime(),
      valid_from: z.iso.datetime(),
      /** Inclusive at second precision: ending at 23:59:59 local still covers that day. */
      valid_until: z.iso.datetime(),
    }),
    /**
     * Set when the points are the highs and lows of a published table. They
     * are then the only heights known: nothing may be drawn between them.
     */
    table: tideTableSchema.optional(),
    /** Only points inside the local day, ascending. */
    points: z.array(tidePointSchema).min(1),
  }),
  z.strictObject({
    data_available: z.literal(false),
    reason: z.enum(["no_series", "stale", "provider_failed", "series_invalid"]),
    timezone: z.string().min(1),
    local_date: z.iso.date(),
    /** The last successful fetch, when one is recorded. */
    last_good_fetch_at: z.iso.datetime().nullable(),
  }),
]);
export type TideData = z.infer<typeof tideDataSchema>;

export const tideResponseSchema = successEnvelopeSchema(tideDataSchema);
