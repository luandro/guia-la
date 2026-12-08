// Contracts of the media registration route (07-6b): metadata only, no upload
// or presign (07-7). A media row is a draft until 07-7 publishes it.
import { localeSchema } from "@guia-la/core";
import { z } from "zod";

import {
  adminPlaceParamsSchema,
  adminPlaceQuerySchema,
  checkedAtInputSchema,
  httpsUrlSchema,
} from "./admin-place";
import { successEnvelopeSchema } from "./envelope";

/**
 * The storage key (07-6b round 1): a lowercase relative key, never a URL,
 * never a path that climbs out or collapses a segment. The data layer checks
 * the same rule; this is the wire's own gate.
 */
export const storageKeySchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._/-]{0,254}$/, "a lowercase relative storage key")
  .refine(
    (key) => !key.includes("..") && !key.includes("//"),
    "no . or // segments",
  );

/** One locale of alt text: the stored shape (text plus its machine-translated flag). */
export const mediaAltEntrySchema = z.strictObject({
  text: z.string().min(1),
  machineTranslated: z.boolean(),
});

/**
 * D-14: per-locale alt text, at least one locale, only the six UI locales.
 * Strict on both levels: an unknown locale or entry key is refused.
 */
export const adminMediaAltSchema = z
  .partialRecord(localeSchema, mediaAltEntrySchema)
  .refine((alt) => Object.keys(alt).length > 0, "at least one locale entry");

/**
 * POST .../places/:placeId/media. license, attribution, rights_note and
 * source are strings only here on purpose: the route answers 422
 * (unprocessable) when one is blank, not 400, because the body is well formed
 * and the metadata is what is missing.
 */
export const adminMediaCreateBodySchema = z.strictObject({
  /** Metadata only; no upload exists until 07-7. */
  storage_key: storageKeySchema,
  attribution: z.string().max(500).optional(),
  rights_note: z.string(),
  alt: adminMediaAltSchema,
  source: z.string(),
  source_url: httpsUrlSchema,
  checked_at: checkedAtInputSchema,
  license: z.string().max(500).optional(),
});
export type AdminMediaCreateInput = z.input<typeof adminMediaCreateBodySchema>;

/** A registered media row as the editor sees it. No destination, no owner field. */
export const adminMediaDataSchema = z.strictObject({
  id: z.uuid(),
  place_id: z.uuid(),
  storage_key: z.string().min(1),
  attribution: z.string().min(1),
  rights_note: z.string().min(1),
  alt: adminMediaAltSchema,
  source: z.string().min(1),
  /** As stored: http or https. A new registration must be https. */
  source_url: z.url(),
  checked_at: z.iso.datetime(),
  license: z.string().min(1),
  /** 07-7 publishes media; a registration here is always a draft. */
  status: z.literal("draft"),
});
export type AdminMediaData = z.infer<typeof adminMediaDataSchema>;

export const adminMediaResponseSchema =
  successEnvelopeSchema(adminMediaDataSchema);

/** The place is named by the path (its slug and UUID); no query key. */
export const adminMediaParamsSchema = adminPlaceParamsSchema;
export const adminMediaQuerySchema = adminPlaceQuerySchema;
