// Contracts of the editor place routes under /v1/admin (07-6a).
import { z } from "zod";

import { destinationParamsSchema } from "./destination";
import { successEnvelopeSchema } from "./envelope";

// RED (07-6a): fail-closed stubs. Every export exists with its final name
// and refuses every value, so the route, client and OpenAPI tests fail on
// assertions; admin-place.test.ts is the specification.

/** A place slug in a body: core's pattern, at most 200 characters. */
export const placeSlugSchema = z.never();

export const latitudeSchema = z.never();
export const longitudeSchema = z.never();

/** What an editor may register as a source. */
export const httpsUrlSchema = z.never();

/** When the source was checked, on the wire. */
export const checkedAtInputSchema = z.never();

/** D-14: a per-locale map of complete entries. */
export const adminPlaceContentSchema = z.never();

/** POST /v1/admin/destinations/:slug/places: a new place. */
export const adminPlaceCreateBodySchema = z
  .strictObject({})
  .refine(() => false, "not built");

/** PATCH /v1/admin/destinations/:slug/places/:placeId: the version and a patch. */
export const adminPlaceUpdateBodySchema = z
  .strictObject({})
  .refine(() => false, "not built");

/** The create body for one destination. */
export const adminPlaceCreateBody = (defaultLocale: string) => {
  void defaultLocale;
  return adminPlaceCreateBodySchema;
};

/** The update body for one destination. */
export const adminPlaceUpdateBody = (defaultLocale: string) => {
  void defaultLocale;
  return adminPlaceUpdateBodySchema;
};

/** A place as an editor sees it. */
export const adminPlaceDataSchema = z.never();
export type AdminPlaceData = z.infer<typeof adminPlaceDataSchema>;

/** GET and POST /v1/admin/destinations/:slug/places: the destination slug. */
export const adminPlaceListParamsSchema = destinationParamsSchema;

/** .../places/:placeId: the slug and the place's UUID. */
export const adminPlaceParamsSchema = z.strictObject({
  slug: z.never(),
  placeId: z.never(),
});

/** No query key on any admin place route. */
export const adminPlaceQuerySchema = z.strictObject({});

export const adminPlaceResponseSchema =
  successEnvelopeSchema(adminPlaceDataSchema);
export const adminPlaceListResponseSchema = successEnvelopeSchema(
  z.array(adminPlaceDataSchema),
);
