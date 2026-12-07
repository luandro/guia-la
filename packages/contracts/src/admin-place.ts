// Contracts of the editor place routes under /v1/admin (07-6a): the drafts of
// a destination, and the writes on a place. A write never names the
// destination, the id, the status or the version it creates at: those belong
// to the path and to the server, so the bodies are strict and refuse them.
import { contentEntrySchema, localeSchema, SLUG_PATTERN } from "@guia-la/core";
import type { Locale } from "@guia-la/core";
import { z } from "zod";

import { destinationParamsSchema, slugSchema } from "./destination";
import { successEnvelopeSchema } from "./envelope";

/** A place slug in a body: core's pattern, at most 200 characters (the database's own limit). */
export const placeSlugSchema = z
  .string()
  .max(200)
  .regex(SLUG_PATTERN, "kebab-case ascii slug");

export const latitudeSchema = z.number().min(-90).max(90);
export const longitudeSchema = z.number().min(-180).max(180);

/** Non-empty once SQLite's trim() (spaces only) is applied: the column CHECK's own rule. */
const nonBlank = z
  .string()
  .refine((value) => value.replace(/^ +| +$/g, "") !== "", "not blank");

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
 * holds and at least one field to set.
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
  })
  .refine(
    (body) => Object.keys(body).some((key) => key !== "version"),
    "a patch sets no field",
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

/** No query key on any admin place route: the destination is the path's, never a query's. */
export const adminPlaceQuerySchema = z.strictObject({});

/** GET, POST and PATCH on a place: the place in the success envelope. */
export const adminPlaceResponseSchema =
  successEnvelopeSchema(adminPlaceDataSchema);
export const adminPlaceListResponseSchema = successEnvelopeSchema(
  z.array(adminPlaceDataSchema),
);
