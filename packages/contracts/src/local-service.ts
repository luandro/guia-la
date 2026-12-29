import {
  isBlank,
  PAYMENTS,
  VEHICLES,
  WEEKDAYS,
  type DriverDetails,
} from "@guia-la/core";
import { z } from "zod";

import { slugSchema } from "./destination";
import { successEnvelopeSchema } from "./envelope";
import {
  localizedValueSchema,
  placeListQuerySchema,
  placeQuerySchema,
} from "./place";

/** Checks that parentheses come in matched, non-nested pairs in one linear pass. */
function hasBalancedParentheses(value: string): boolean {
  let open = false;
  for (const ch of value) {
    if (ch === "(") {
      if (open) return false;
      open = true;
    } else if (ch === ")") {
      if (!open) return false;
      open = false;
    }
  }
  return !open;
}

/**
 * A published phone number, as the `tel:` action dials it: an optional
 * leading +, then digits with single spaces, dots, dashes or matched,
 * non-nested parentheses between them; 6 to 15 digits in all (E.164 caps a
 * number at 15). The character class is matched in one linear pass and the
 * shape rules are plain checks, so no input can make the validator backtrack.
 */
export const servicePhoneSchema = z
  .string()
  .max(32)
  .regex(/^\+?[0-9() .-]+$/, "phone number")
  .refine(
    (value) =>
      /^\+?\(?[0-9]/.test(value) &&
      /[0-9]\)?$/.test(value) &&
      !/[ .-]{2}/.test(value) &&
      hasBalancedParentheses(value),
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

/** Each entry once. */
const each = <T extends string>(values: readonly [T, ...T[]]) =>
  z
    .array(z.enum(values))
    .max(values.length)
    .refine((list) => new Set(list).size === list.length, "one is repeated");
const localTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:mm local time");

/** The days and the local hours a driver works. */
export const driverHoursSchema = z.strictObject({
  days: each(WEEKDAYS).min(1),
  from: localTime,
  until: localTime,
});
export const driverAreaSchema = z
  .string()
  .max(120)
  .refine((value) => !isBlank(value), "is blank");
export const driverPriceSchema = z.number().positive().max(10_000);
export const driverPaymentsSchema = each(PAYMENTS);

/** What a moto-taxi driver told us, in the form visitors get it (D-31). */
export const driverDetailsSchema = z.strictObject({
  vehicle: z.enum(VEHICLES),
  whatsapp: z.boolean(),
  hours: driverHoursSchema.nullable(),
  area: driverAreaSchema.nullable(),
  price_from: driverPriceSchema.nullable(),
  payments: driverPaymentsSchema,
}) satisfies z.ZodType<DriverDetails>;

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
  /** Only on a moto-taxi: its driver, a person and no place. */
  driver: driverDetailsSchema.optional(),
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

/** Service filters: ?locale=, ?category=, ?limit= 1..100 (default 50). */
export const localServiceListQuerySchema = placeListQuerySchema.omit({
  details: true,
});
export const localServiceQuerySchema = placeQuerySchema.omit({ details: true });

export const localServiceResponseSchema = successEnvelopeSchema(
  localServiceDataSchema,
);
export const localServiceListResponseSchema = successEnvelopeSchema(
  z.array(localServiceDataSchema),
);
