import { z } from "zod";

import { slugSchema } from "./destination";
import { successEnvelopeSchema } from "./envelope";
import {
  localizedValueSchema,
  placeListQuerySchema,
  placeQuerySchema,
} from "./place";

/**
 * A published phone number, as the `tel:` action dials it: an optional
 * leading +, then digits with single spaces, dots, dashes or parentheses
 * between them; 6 to 15 digits in all (E.164 caps a number at 15). The
 * character class is matched in one linear pass and the shape rules are
 * plain checks, so no input can make the validator backtrack.
 */
export const servicePhoneSchema = z
  .string()
  .max(32)
  .regex(/^\+?[0-9() .-]+$/, "phone number")
  .refine(
    (value) =>
      /^\+?\(?[0-9]/.test(value) &&
      /[0-9]\)?$/.test(value) &&
      !/[ .-]{2}/.test(value),
    "phone number",
  )
  .refine((value) => {
    const digits = value.replace(/[^0-9]/g, "").length;
    return digits >= 6 && digits <= 15;
  }, "6 to 15 digits");

/**
 * What a visitor may see of a business contact (08-5, D-13b). It is present
 * only when the person consented, an editor chose to publish it and the
 * service is published (packages/db contacts.ts decides); otherwise the
 * service carries `contact: null`. The consent flags themselves never leave
 * the API: they are editorial records, not visitor data.
 */
export const serviceContactSchema = z.strictObject({
  phone: servicePhoneSchema.nullable(),
  email: z.email().nullable(),
});
export type ServiceContact = z.infer<typeof serviceContactSchema>;

/**
 * One editorially verified local service (08-5): a moto-taxi or another
 * business an editor recorded. `category_id` is the category of the place the
 * service is linked to (local_services.place_id), so the destination's own
 * categories name the kind of service without a schema change. The place id
 * itself is not served: the linked place may still be a draft.
 */
export const localServiceDataSchema = z.strictObject({
  id: z.string().min(1),
  slug: slugSchema,
  category_id: z.string().min(1),
  name: localizedValueSchema,
  summary: localizedValueSchema,
  contact: serviceContactSchema.nullable(),
  source: z.string().min(1),
  source_url: z.url(),
  checked_at: z.iso.datetime(),
  license: z.string().min(1),
});
export type LocalServiceData = z.infer<typeof localServiceDataSchema>;

export const localServiceParamsSchema = z.strictObject({
  slug: slugSchema,
  serviceSlug: slugSchema,
});

/** GET /v1/destinations/:slug/services: the destination slug only. */
export const listLocalServicesParamsSchema = localServiceParamsSchema.pick({
  slug: true,
});

/** The same query as the places list: ?locale=, ?category=, ?limit= 1..100 (default 50). */
export const localServiceListQuerySchema = placeListQuerySchema;
export const localServiceQuerySchema = placeQuerySchema;

export const localServiceResponseSchema = successEnvelopeSchema(
  localServiceDataSchema,
);
export const localServiceListResponseSchema = successEnvelopeSchema(
  z.array(localServiceDataSchema),
);
