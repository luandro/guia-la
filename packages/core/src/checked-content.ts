import { z } from "zod";

import { destinationIdSchema } from "./identity";
import {
  CATEGORY_IDS,
  contentEntrySchema,
  isCalendarDate,
  localeSchema,
  type Locale,
} from "./domain";
import { WEEKDAYS } from "./schedule";
import { isSlug } from "./slug";

/**
 * The one file a launch loads (docs/features/launch-cotiju-app): places,
 * boat times and moto-taxi stands, each with where it came from, when it was
 * checked and on what terms. It is private until published and never lives in
 * this repository. `sample: true` marks made-up content for a test site; the
 * live site refuses it.
 */

const text = z.string().trim().min(1);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD")
  .refine(isCalendarDate, "real calendar date");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:mm local time");
const slug = z.string().max(100).refine(isSlug, "kebab-case ascii slug");

const provenance = {
  /** A role or organization, never a private person. */
  source: text,
  sourceUrl: z.url({ protocol: /^https?$/ }),
  checkedAt: date,
  license: text,
};

const content = z.partialRecord(localeSchema, contentEntrySchema);
const location = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export const checkedPlaceSchema = z.strictObject({
  slug,
  category: z.enum(CATEGORY_IDS),
  location,
  content,
  ...provenance,
});
export type CheckedPlace = z.infer<typeof checkedPlaceSchema>;

const boatExceptionSchema = z
  .strictObject({
    date,
    kind: z.enum(["added", "cancelled"]),
    departures: z.array(time).min(1).optional(),
  })
  .refine((e) => e.kind !== "added" || e.departures !== undefined, {
    path: ["departures"],
    message: "an added date needs departures",
  });

export const checkedBoatSchema = z
  .strictObject({
    slug,
    from: text,
    to: text,
    operator: text,
    days: z
      .array(z.enum(WEEKDAYS))
      .min(1)
      .refine((d) => new Set(d).size === d.length, "a day is repeated"),
    departures: z
      .array(time)
      .min(1)
      .refine((d) => new Set(d).size === d.length, "a time is repeated"),
    exceptions: z.array(boatExceptionSchema).default([]),
    validFrom: date,
    validUntil: date,
    ...provenance,
  })
  .refine((b) => b.validUntil >= b.validFrom, {
    path: ["validUntil"],
    message: "validUntil must not precede validFrom",
  });
export type CheckedBoat = z.infer<typeof checkedBoatSchema>;

/**
 * A moto-taxi stand. A phone number needs the day its owner agreed to have it
 * published; without one the stand is listed with no way to call it.
 */
export const checkedServiceSchema = z
  .strictObject({
    slug,
    location,
    content,
    phone: text.optional(),
    phoneConsentOn: date.optional(),
    ...provenance,
  })
  .refine((s) => s.phone === undefined || s.phoneConsentOn !== undefined, {
    path: ["phoneConsentOn"],
    message: "a phone number needs the date its owner agreed",
  });
export type CheckedService = z.infer<typeof checkedServiceSchema>;

export const checkedContentSchema = z
  .strictObject({
    destination: destinationIdSchema,
    sample: z.boolean().default(false),
    places: z.array(checkedPlaceSchema).min(1),
    boats: z.array(checkedBoatSchema).default([]),
    services: z.array(checkedServiceSchema).default([]),
  })
  .superRefine((file, ctx) => {
    for (const list of ["places", "boats", "services"] as const) {
      const seen = new Set<string>();
      file[list].forEach((row, index) => {
        if (seen.has(row.slug)) {
          ctx.addIssue({
            code: "custom",
            path: [list, index, "slug"],
            message: `"${row.slug}" is used twice`,
          });
        }
        seen.add(row.slug);
        if (!file.sample && /synthetic/i.test(row.source)) {
          ctx.addIssue({
            code: "custom",
            path: [list, index, "source"],
            message: "made-up content belongs in a file marked sample: true",
          });
        }
      });
    }
  });
export type CheckedContent = z.infer<typeof checkedContentSchema>;

/**
 * Read a content file. Every entry a visitor reads needs text in the
 * destination's default locale, because the other languages fall back to it.
 */
export function parseCheckedContent(
  raw: unknown,
  defaultLocale: Locale,
):
  | { ok: true; value: CheckedContent }
  | { ok: false; error: { message: string } } {
  const parsed = checkedContentSchema.safeParse(raw);
  const problems = parsed.success
    ? (["places", "services"] as const).flatMap((list) =>
        parsed.data[list].flatMap((row, index) =>
          row.content[defaultLocale] === undefined
            ? [`${list}.${index}.content: needs text in ${defaultLocale}`]
            : [],
        ),
      )
    : parsed.error.issues.map(
        (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
      );
  if (parsed.success && problems.length === 0) {
    return { ok: true, value: parsed.data };
  }
  return {
    ok: false,
    error: { message: `content file invalid: ${problems.join("; ")}` },
  };
}
