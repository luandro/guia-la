import { z } from "zod";

import { slugSchema } from "./destination";
import { successEnvelopeSchema } from "./envelope";

export const boatParamsSchema = z.strictObject({ slug: slugSchema });

/** The range `?limit=` accepts; OpenAPI states it in prose. */
const LIMIT = { minimum: 1, maximum: 20 } as const;

// The wire text is the range itself: one or two digits, leading zeros
// allowed, so a validator can check exactly what the route accepts. JSON
// Schema ignores minimum and maximum on a string, and the transform keeps
// the wire value a string.
const limitSchema = z
  .string()
  .regex(/^(?:0?[1-9]|1[0-9]|20)$/)
  .transform(Number)
  .pipe(z.int().min(LIMIT.minimum).max(LIMIT.maximum))
  .meta(LIMIT);

/**
 * ?limit= is 1..20 (default 5). There is no way to ask for another instant:
 * time comes only from the server clock, so `at` is an unknown key and a 400.
 * ?provenance=1 (08-3a) opts in to per-departure provenance; any other value
 * is a 400, so the flag has exactly one spelling and one cache key.
 */
export const boatQuerySchema = z.strictObject({
  limit: limitSchema.optional(),
  provenance: z
    .literal("1")
    .meta({
      description:
        "Send 1 to add each departure's schedule provenance; any other value is a 400.",
    })
    .optional(),
});

export const departureSchema = z.strictObject({
  schedule_id: z.string().min(1),
  route_from: z.string().min(1),
  route_to: z.string().min(1),
  operator: z.string().min(1),
  /** The absolute departure instant (UTC). */
  departs_at: z.iso.datetime(),
  /** The same departure as a local calendar date and wall time. */
  local_date: z.iso.date(),
  local_time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  /** Relative to the destination's local day at request time. */
  day: z.enum(["today", "tomorrow", "later"]),
});
export type DeparturePayload = z.infer<typeof departureSchema>;

/** The unavailable payload never carries a departure, only why. */
export const boatDataSchema = z.discriminatedUnion("data_available", [
  z.strictObject({
    data_available: z.literal(true),
    timezone: z.string().min(1),
    local_date: z.iso.date(),
    departures: z.array(departureSchema),
    /** Set when the list is empty but a later local day has service. */
    next_service_date: z.iso.date().nullable(),
  }),
  z.strictObject({
    data_available: z.literal(false),
    reason: z.enum(["schedule_expired", "schedule_invalid"]),
    timezone: z.string().min(1),
    local_date: z.iso.date(),
    departures: z.array(departureSchema).length(0),
    /** Local date the latest schedule ended, when known. */
    valid_until: z.iso.date().nullable(),
  }),
]);
export type BoatData = z.infer<typeof boatDataSchema>;

export const boatResponseSchema = successEnvelopeSchema(boatDataSchema);

/**
 * A departure with the provenance of the published schedule it came from
 * (08-3a): who the timetable is from, where it was read, when an editor last
 * checked it and under which license. Sent only for ?provenance=1.
 */
export const departureProvenanceSchema = departureSchema.extend({
  source: z.string().min(1),
  source_url: z.url(),
  checked_at: z.iso.datetime(),
  license: z.string().min(1),
});
export type DepartureProvenancePayload = z.infer<
  typeof departureProvenanceSchema
>;

/** The ?provenance=1 payload: the same states, provenance on each departure. */
export const boatProvenanceDataSchema = z.discriminatedUnion("data_available", [
  boatDataSchema.options[0].extend({
    departures: z.array(departureProvenanceSchema),
  }),
  boatDataSchema.options[1].extend({
    departures: z.array(departureProvenanceSchema).length(0),
  }),
]);
export type BoatProvenanceData = z.infer<typeof boatProvenanceDataSchema>;

export const boatProvenanceResponseSchema = successEnvelopeSchema(
  boatProvenanceDataSchema,
);

/**
 * What GET /boats/next can answer: the default shape, or the opt-in shape
 * when the request carried ?provenance=1.
 */
export const boatNextResponseSchema = z.union([
  boatResponseSchema,
  boatProvenanceResponseSchema,
]);
