// Contracts of the editor local service routes under /v1/admin (08-5c): every
// service of a destination, and the writes on one. A write never names the
// destination, the id, the status, the version or the creator: those belong
// to the path and to the server, so the bodies are strict and refuse them.
//
// The contact and the consent flags travel together: contact_consent is the
// editor's record that the person agreed, publish_contact the editor's choice
// to show the contact to visitors. The server refuses a published contact
// without consent (422), and withdrawing consent stops publishing it.
import { isBlank } from "@guia-la/core";
import type { Locale } from "@guia-la/core";
import { z } from "zod";

import {
  adminPlaceContentSchema,
  adminPlaceCursorSchema,
  checkedAtInputSchema,
  httpsUrlSchema,
} from "./admin-place";
import { destinationParamsSchema, slugSchema } from "./destination";
import { successEnvelopeSchema } from "./envelope";
import { servicePhoneSchema } from "./local-service";
import { placeListQuerySchema } from "./place";

const nonBlank = z.string().refine((value) => !isBlank(value), "not blank");

/** A contact email as an editor records it: a plain address, at most 254 characters. */
export const serviceEmailSchema = z.email().max(254);

const fields = {
  slug: slugSchema,
  /** A place of the same destination; its category names the kind of service. */
  place_id: z.string().min(1).max(200),
  content: adminPlaceContentSchema,
  contact_phone: servicePhoneSchema.nullable(),
  contact_email: serviceEmailSchema.nullable(),
  /** The editor's record that the person agreed to have the contact shown. */
  contact_consent: z.boolean(),
  /** The editor's choice to show the contact; needs contact_consent. */
  publish_contact: z.boolean(),
  source: nonBlank,
  source_url: httpsUrlSchema,
  checked_at: checkedAtInputSchema,
  license: nonBlank,
};

/** POST /v1/admin/destinations/:slug/services: a new service. It becomes a draft. */
export const adminServiceCreateBodySchema = z.strictObject(fields);
export type AdminServiceCreateInput = z.input<
  typeof adminServiceCreateBodySchema
>;

/** PATCH .../services/:serviceId: the version the editor holds and at least one field. */
export const adminServiceUpdateBodySchema = z
  .strictObject({
    version: z.int().positive(),
    slug: fields.slug.optional(),
    place_id: fields.place_id.optional(),
    content: fields.content.optional(),
    contact_phone: fields.contact_phone.optional(),
    contact_email: fields.contact_email.optional(),
    contact_consent: fields.contact_consent.optional(),
    publish_contact: fields.publish_contact.optional(),
    source: fields.source.optional(),
    source_url: fields.source_url.optional(),
    checked_at: fields.checked_at.optional(),
    license: fields.license.optional(),
  })
  .refine(
    (body) => Object.keys(body).some((key) => key !== "version"),
    "a patch sets no field",
  );
export type AdminServiceUpdateInput = z.input<
  typeof adminServiceUpdateBodySchema
>;

/** The destination's default-locale entry is reviewed content, never machine translated. */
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

export const adminServiceCreateBody = (defaultLocale: Locale) =>
  adminServiceCreateBodySchema.refine(reviewedIn(defaultLocale), NOT_REVIEWED);
export const adminServiceUpdateBody = (defaultLocale: Locale) =>
  adminServiceUpdateBodySchema.refine(reviewedIn(defaultLocale), NOT_REVIEWED);

/**
 * A stored service id. local_services.id is text: new services get a UUID,
 * and rows that already exist, such as the Cotijuba fixture's fx-svc-001,
 * keep theirs, so an editor can still reach them (Codex review on #173).
 */
export const serviceIdSchema = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);

/** A service as an editor sees it: the stored row, contact and flags included. */
export const adminServiceDataSchema = z.strictObject({
  id: serviceIdSchema,
  slug: slugSchema,
  place_id: z.string().min(1),
  content: adminPlaceContentSchema,
  contact_phone: z.string().min(1).nullable(),
  contact_email: z.string().min(1).nullable(),
  contact_consent: z.boolean(),
  publish_contact: z.boolean(),
  source: z.string().min(1),
  source_url: z.url(),
  checked_at: z.iso.datetime(),
  license: z.string().min(1),
  status: z.enum(["draft", "published"]),
  version: z.int().positive(),
});
export type AdminServiceData = z.infer<typeof adminServiceDataSchema>;

export const adminServiceListParamsSchema = destinationParamsSchema;

/** .../services/:serviceId: the slug and the service's stored id. */
export const adminServiceParamsSchema = z.strictObject({
  slug: slugSchema,
  serviceId: serviceIdSchema,
});

/** GET .../services: ?limit= 1..100 (default 50) and ?cursor= the page before's next_cursor. */
export const adminServiceListQuerySchema = z.strictObject({
  limit: placeListQuerySchema.shape.limit,
  cursor: adminPlaceCursorSchema.optional(),
});

/** No query key on POST .../services or on a service's own routes. */
export const adminServiceQuerySchema = z.strictObject({});

export const adminServiceResponseSchema = successEnvelopeSchema(
  adminServiceDataSchema,
);
/** GET .../services: one page of every service, drafts included. */
export const adminServiceListResponseSchema = successEnvelopeSchema(
  z.array(adminServiceDataSchema),
).extend({ next_cursor: adminPlaceCursorSchema.nullable() });
