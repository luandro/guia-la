import { z } from "zod";

import { destinationParamsSchema } from "./destination";
import { successEnvelopeSchema } from "./envelope";

/** A UTC calendar day: YYYY-MM-DD, and a real date (2026-02-30 is refused). */
export const daySchema = z.iso.date();

/** GET /v1/admin/destinations/:slug/cost: the destination slug only. */
export const adminCostParamsSchema = destinationParamsSchema;
/** An optional inclusive UTC day range; the route defaults to the last 7 days. */
export const adminCostQuerySchema = z.strictObject({
  from: daySchema.optional(),
  to: daySchema.optional(),
});

/** One route's counts on one day for one destination. */
export const adminCostRowSchema = z.strictObject({
  day: daySchema,
  route: z.string().min(1).max(200),
  requests: z.int().nonnegative(),
  queries: z.int().nonnegative(),
  rows_read: z.int().nonnegative(),
  rows_written: z.int().nonnegative(),
});
export type AdminCostRow = z.infer<typeof adminCostRowSchema>;

export const adminCostTotalsSchema = z.strictObject({
  requests: z.int().nonnegative(),
  queries: z.int().nonnegative(),
  rows_read: z.int().nonnegative(),
  rows_written: z.int().nonnegative(),
});

/**
 * What the endpoint answers: where the numbers live (an isolate's memory,
 * never a durable store), when collection started, the range served, and the
 * rows. Quotas are left out: D1 quotas are account-wide, so a per-destination
 * number would mislead.
 */
export const adminCostDataSchema = z.strictObject({
  scope: z.literal("isolate"),
  collecting_since: z.iso.datetime().nullable(),
  from: daySchema,
  to: daySchema,
  rows: z.array(adminCostRowSchema).max(5000),
  totals: adminCostTotalsSchema,
});
export type AdminCostData = z.infer<typeof adminCostDataSchema>;

/** GET /v1/admin/destinations/:slug/cost: the report in the success envelope. */
export const adminCostResponseSchema =
  successEnvelopeSchema(adminCostDataSchema);
