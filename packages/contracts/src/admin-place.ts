// Contracts of the editor place routes under /v1/admin (07-6a): the drafts of
// a destination, and the writes on a place. A write never names the
// destination, the id, the status or the version it creates at: those belong
// to the path and to the server, so the bodies are strict and refuse them.
import {
  contentEntrySchema,
  isBlank,
  localeSchema,
  reviewedFieldsSchema,
  UI_LOCALES,
} from "@guia-la/core";
import type { Locale } from "@guia-la/core";
import { z } from "zod";

import { destinationParamsSchema, slugSchema } from "./destination";
import { successEnvelopeSchema } from "./envelope";
import { placeListQuerySchema } from "./place";

/**
 * A place slug in a body: the one slug validator every path and query uses
 * (core's pattern, at most 100 characters; 07-6a round 2), so a slug a write
 * stores is one a path can look up.
 */
export const placeSlugSchema = slugSchema;

export const latitudeSchema = z.number().min(-90).max(90);
export const longitudeSchema = z.number().min(-180).max(180);

/** Non-empty once every Unicode whitespace is trimmed (the API's rule, stricter than the column CHECK's). */
const nonBlank = z.string().refine((value) => !isBlank(value), "not blank");

/** What an editor may register as a source: an absolute https URL with a host. */
export const httpsUrlSchema = z
  .url({ protocol: /^https$/ })
  .regex(/^https:\/\/[^\s/?#]+/, "an absolute https URL with a host");

/**
 * When the source was checked: UTC ISO 8601 ("Z"), after the epoch. The
 * column stores a positive integer of milliseconds.
 */
export const checkedAtInputSchema = z.iso
  .datetime()
  .refine((value) => Date.parse(value) > 0, "after the epoch");

/**
 * D-14: a per-locale map of complete entries, at least one locale, and only
 * the six UI locales. Strict on both levels: an unknown locale or an unknown
 * entry key is refused, never dropped.
 */
export const adminPlaceContentSchema = z
  .partialRecord(localeSchema, contentEntrySchema.strict())
  .refine(
    (content) => Object.keys(content).length > 0,
    "at least one locale entry",
  );

const createFields = z.strictObject({
  slug: placeSlugSchema,
  category_id: z.string().min(1).max(200),
  lat: latitudeSchema,
  lng: longitudeSchema,
  source: nonBlank,
  source_url: httpsUrlSchema,
  checked_at: checkedAtInputSchema,
  license: nonBlank,
  content: adminPlaceContentSchema,
});

/** POST /v1/admin/destinations/:slug/places: a new place. It becomes a draft. */
export const adminPlaceCreateBodySchema = createFields;
export type AdminPlaceCreateInput = z.input<typeof adminPlaceCreateBodySchema>;

/**
 * PATCH /v1/admin/destinations/:slug/places/:placeId: the version the editor
 * holds and at least one field to set. `reviewed` names the locales whose
 * translation the editor checked: a reviewed locale the body does not send
 * loses its machine_translated flag, and a locale cannot be both reviewed and
 * sent with machineTranslated true (07-6b round 1). `reviewed_fields`
 * clears only the named fields, even when the same locale includes new text.
 */
export const adminPlaceUpdateBodySchema = z
  .strictObject({
    version: z.int().positive(),
    slug: placeSlugSchema.optional(),
    category_id: z.string().min(1).max(200).optional(),
    lat: latitudeSchema.optional(),
    lng: longitudeSchema.optional(),
    source: nonBlank.optional(),
    source_url: httpsUrlSchema.optional(),
    checked_at: checkedAtInputSchema.optional(),
    license: nonBlank.optional(),
    content: adminPlaceContentSchema.optional(),
    reviewed: z.array(localeSchema).max(UI_LOCALES.length).optional(),
    reviewed_fields: reviewedFieldsSchema.optional(),
  })
  .refine(
    (body) => Object.keys(body).some((key) => key !== "version"),
    "a patch sets no field",
  )
  .refine(
    (body) =>
      body.reviewed === undefined ||
      (new Set(body.reviewed).size === body.reviewed.length &&
        body.reviewed.every(
          (locale) => body.content?.[locale]?.machineTranslated !== true,
        )),
    {
      path: ["reviewed"],
      message: "reviewed names a locale twice or one sent machine translated",
    },
  );
export type AdminPlaceUpdateInput = z.input<typeof adminPlaceUpdateBodySchema>;

/**
 * The destination's default locale is reviewed content: an editor never
 * files its entry as machine translated. Which locale that is belongs to the
 * destination, so the route builds the body for it; the OpenAPI document,
 * which knows no destination, states the base schema only.
 */
const reviewedIn =
  (defaultLocale: Locale) =>
  (body: {
    content?: Partial<Record<Locale, { machineTranslated: boolean }>>;
  }) => {
    const entry = body.content?.[defaultLocale];
    return entry === undefined || entry.machineTranslated === false;
  };
const NOT_REVIEWED = {
  path: ["content"],
  message: "the default locale's entry is not machine translated",
};

/** The create body for one destination. */
export const adminPlaceCreateBody = (defaultLocale: Locale) =>
  adminPlaceCreateBodySchema.refine(reviewedIn(defaultLocale), NOT_REVIEWED);

/** The update body for one destination: the rule holds for the locales it sends. */
export const adminPlaceUpdateBody = (defaultLocale: Locale) =>
  adminPlaceUpdateBodySchema.refine(reviewedIn(defaultLocale), NOT_REVIEWED);

/** A place as an editor sees it: the stored row on the wire, with its status and version. */
export const adminPlaceDataSchema = z.strictObject({
  /** Server-generated. */
  id: z.uuid(),
  slug: placeSlugSchema,
  category_id: z.string().min(1),
  lat: latitudeSchema,
  lng: longitudeSchema,
  /** Every locale the row holds, as stored: no fallback is applied here. */
  content: adminPlaceContentSchema,
  source: z.string().min(1),
  /** As stored: http or https. A new source must be https. */
  source_url: z.url(),
  checked_at: z.iso.datetime(),
  license: z.string().min(1),
  status: z.enum(["draft", "published"]),
  /** Bumped by every write; an update names the version it expects. */
  version: z.int().positive(),
});
export type AdminPlaceData = z.infer<typeof adminPlaceDataSchema>;

/** GET and POST /v1/admin/destinations/:slug/places: the destination slug, the public route's validator. */
export const adminPlaceListParamsSchema = destinationParamsSchema;

/** .../places/:placeId: the slug and the place's UUID. */
export const adminPlaceParamsSchema = z.strictObject({
  slug: slugSchema,
  placeId: z.uuid(),
});

/**
 * The cursor of the draft list on the wire: opaque text the client passes
 * back unchanged. It is base64url, at most 800 characters (an id of 200
 * characters is at most 600 bytes in UTF-8) and safe in a URL; what it holds
 * is the server's, not the client's to read.
 */
export const adminPlaceCursorSchema = z
  .string()
  .min(1)
  .max(800)
  .regex(/^[A-Za-z0-9_-]+$/);

/**
 * GET /v1/admin/destinations/:slug/places: ?limit= an integer 1..100 (50 by
 * default, the public list's own limit) and ?cursor= the next_cursor of the
 * page before. No other key: the destination is the path's, never a query's.
 */
export const adminPlaceListQuerySchema = z.strictObject({
  limit: placeListQuerySchema.shape.limit,
  cursor: adminPlaceCursorSchema.optional(),
});

/** No query key on POST .../places or on a place's own routes. */
export const adminPlaceQuerySchema = z.strictObject({});

/** GET, POST and PATCH on a place: the place in the success envelope. */
export const adminPlaceResponseSchema =
  successEnvelopeSchema(adminPlaceDataSchema);
/**
 * GET .../places: one page of drafts. `next_cursor` names the page that
 * follows and is null on the last one. A page is shorter than its limit, or
 * empty, when it read rows the contract cannot serve; it is still not the
 * last one while `next_cursor` is set.
 */
export const adminPlaceListResponseSchema = successEnvelopeSchema(
  z.array(adminPlaceDataSchema),
).extend({ next_cursor: adminPlaceCursorSchema.nullable() });
