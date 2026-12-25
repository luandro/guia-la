// Contracts of the media registration route (07-6b): metadata only, no upload
// or presign (07-7). A media row is a draft until 07-7 publishes it.
import { BLANK_TEXT, localeSchema } from "@guia-la/core";
import { z } from "zod";

import {
  adminPlaceParamsSchema,
  adminPlaceQuerySchema,
  checkedAtInputSchema,
  httpsUrlSchema,
} from "./admin-place";
import { successEnvelopeSchema } from "./envelope";

/**
 * The storage key (07-6b round 1, round 2): a lowercase relative key, never a
 * URL, never a path that climbs out, collapses a segment, ends in a slash or
 * holds a "." segment. The data layer checks the same rule; this is the
 * wire's own gate.
 */
export const storageKeySchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._/-]{0,254}$/, "a lowercase relative storage key")
  .refine(
    (key) =>
      !key.includes("..") &&
      !key.includes("//") &&
      !key.endsWith("/") &&
      !key.split("/").includes("."),
    "no ., .. or // segments and no trailing slash",
  );

/** One locale of alt text: the stored shape (text plus its machine-translated flag). */
export const mediaAltEntrySchema = z.strictObject({
  text: z.string().min(1),
  machineTranslated: z.boolean(),
});

/**
 * The request's alt entry: structurally valid but possibly blank, so the
 * route's destination-aware check answers 422 instead of the schema answering
 * 400. The stored and response shapes stay strict (mediaAltEntrySchema).
 */
export const mediaAltEntryInputSchema = z.strictObject({
  text: z.string(),
  machineTranslated: z.boolean(),
});

/**
 * D-14: per-locale alt text, only the six UI locales. Strict on both levels:
 * an unknown locale or entry key is refused. The stored shape needs at least
 * one locale; the request admits an empty map for the route to refuse with
 * 422 (the default locale's entry is the route's own rule).
 */
export const adminMediaAltSchema = z
  .partialRecord(localeSchema, mediaAltEntrySchema)
  .refine((alt) => Object.keys(alt).length > 0, "at least one locale entry");

export const adminMediaAltInputSchema = z.partialRecord(
  localeSchema,
  mediaAltEntryInputSchema,
);

/**
 * A rights field: at most 500 characters once it carries text. A blank value (as isBlank
 * reads it) of any length is admitted, so the route's blank check answers 422 before
 * the length limit. Both branches are part of the schema (not a refine the
 * generated document would drop), so OpenAPI carries the same rule the wire
 * applies: over 500 with text is 400, blank of any length reaches the route
 * (07-6b round 3).
 */
const rightsTextSchema = z.union([
  z.string().max(500),
  z.string().regex(BLANK_TEXT, "blank text"),
]);

/**
 * POST .../places/:placeId/media. license, attribution, rights_note and
 * source are strings only here on purpose: the route answers 422
 * (unprocessable) when one is blank, not 400, because the body is well formed
 * and the metadata is what is missing.
 */
export const adminMediaCreateBodySchema = z.strictObject({
  /** Metadata only; no upload exists until 07-7. */
  storage_key: storageKeySchema,
  attribution: rightsTextSchema.optional(),
  rights_note: z.string(),
  alt: adminMediaAltInputSchema,
  source: z.string(),
  source_url: httpsUrlSchema,
  checked_at: checkedAtInputSchema,
  license: rightsTextSchema.optional(),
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
