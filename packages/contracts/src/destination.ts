import { isSlug, localeSchema } from "@guia-la/core";
import { z } from "zod";

import { successEnvelopeSchema } from "./envelope";

/** The one slug validator: destination and place slugs in paths and queries. */
export const slugSchema = z
  .string()
  .max(100)
  .refine(isSlug, "kebab-case ascii slug");

export const destinationParamsSchema = z.strictObject({ slug: slugSchema });

/** GET /v1/destinations/:slug takes no query parameters. */
export const destinationQuerySchema = z.strictObject({});

export const destinationDataSchema = z.strictObject({
  slug: slugSchema,
  name: z.string().min(1),
  default_locale: localeSchema,
  locales: z.array(localeSchema).min(1),
  timezone: z.string().min(1),
  flags: z.record(z.string(), z.boolean()),
});
export type DestinationData = z.infer<typeof destinationDataSchema>;

export const destinationResponseSchema = successEnvelopeSchema(
  destinationDataSchema,
);
