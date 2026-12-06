import { localeSchema } from "@guia-la/core";
import { z } from "zod";

import { slugSchema } from "./destination";
import { successEnvelopeSchema } from "./envelope";

/**
 * One localized field (D-14): the text, the locale actually served, whether it
 * is the destination default standing in for the requested locale, and
 * whether it is machine translated.
 */
export const localizedValueSchema = z.strictObject({
  value: z.string().min(1),
  locale: localeSchema,
  fallback: z.boolean(),
  machineTranslated: z.boolean(),
});
export type LocalizedValue = z.infer<typeof localizedValueSchema>;

export const placeDataSchema = z.strictObject({
  id: z.string().min(1),
  slug: slugSchema,
  categoryId: z.string().min(1),
  location: z.strictObject({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
  name: localizedValueSchema,
  summary: localizedValueSchema,
  source: z.string().min(1),
  sourceUrl: z.url(),
  checkedAt: z.iso.datetime(),
  license: z.string().min(1),
});
export type PlaceData = z.infer<typeof placeDataSchema>;

export const placeParamsSchema = z.strictObject({
  slug: slugSchema,
  placeSlug: slugSchema,
});

const limitSchema = z
  .string()
  .regex(/^[0-9]{1,3}$/)
  .transform(Number)
  .pipe(z.int().min(1).max(100));

/** Query strings: ?locale= is a locale code, ?limit= an integer 1..100 (default 50). */
export const placeListQuerySchema = z.strictObject({
  locale: localeSchema.optional(),
  category: slugSchema.optional(),
  limit: limitSchema.optional(),
});
export const placeQuerySchema = z.strictObject({
  locale: localeSchema.optional(),
});

export const placeResponseSchema = successEnvelopeSchema(placeDataSchema);
export const placeListResponseSchema = successEnvelopeSchema(
  z.array(placeDataSchema),
);
