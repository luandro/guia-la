import { z } from "zod";

import {
  CATEGORY_IDS,
  contentEntrySchema,
  destinationIdSchema,
  isBlank,
  localeSchema,
  localizedNoteSchema,
  MAX_PLACE_PHOTOS,
  placeOffersSchema,
  placePhotoSchema,
  siteContactSchema,
  VEHICLES,
  WEEKDAYS,
  type Locale,
} from "@guia-la/core";

import { slugSchema } from "./destination";
import {
  driverAreaSchema,
  driverHoursSchema,
  driverPaymentsSchema,
  driverPriceSchema,
  servicePhoneSchema,
} from "./local-service";

/**
 * The one file a launch loads (docs/features/launch-cotiju-app): places,
 * boat times and moto-taxi drivers, each with where it came from, when it was
 * checked and on what terms. It is private until published and never lives in
 * this repository. `sample: true` marks made-up content for a test site; the
 * live site refuses it.
 */

const text = z
  .string()
  .trim()
  .refine((value) => !isBlank(value), "is blank");
const date = z.iso.date("a real YYYY-MM-DD date");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "HH:mm local time");

const provenance = {
  /** A role or organization, never a private person. */
  source: text,
  sourceUrl: z.url({ protocol: /^https?$/ }),
  checkedAt: date,
  license: text,
};

const content = z.partialRecord(
  localeSchema,
  contentEntrySchema.superRefine((entry, ctx) => {
    for (const field of ["name", "summary"] as const) {
      if (isBlank(entry[field])) {
        ctx.addIssue({ code: "custom", path: [field], message: "is blank" });
      }
    }
  }),
);
const location = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

/**
 * A photo needs the day its author agreed in writing to its publication
 * (D-30 d). That day stays in this file; the site shows the credit.
 */
export const checkedPhotoSchema = placePhotoSchema.extend({
  permissionOn: date,
});

export const checkedPlaceSchema = z.strictObject({
  slug: slugSchema,
  category: z.enum(CATEGORY_IDS),
  location,
  content,
  offers: placeOffersSchema.optional(),
  howToGetThere: localizedNoteSchema.optional(),
  tips: localizedNoteSchema.optional(),
  photos: z.array(checkedPhotoSchema).max(MAX_PLACE_PHOTOS).optional(),
  ...provenance,
});
export type CheckedPlace = z.infer<typeof checkedPlaceSchema>;

/** The most exceptions the API serves (apps/api/src/boats.ts). */
export const MAX_BOAT_EXCEPTIONS = 400;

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
    slug: slugSchema,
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
    exceptions: z
      .array(boatExceptionSchema)
      .max(MAX_BOAT_EXCEPTIONS)
      .default([]),
    validFrom: date,
    validUntil: date,
    ...provenance,
  })
  .refine((b) => b.validUntil >= b.validFrom, {
    path: ["validUntil"],
    message: "validUntil must not precede validFrom",
  });
export type CheckedBoat = z.infer<typeof checkedBoatSchema>;

/** The API's lists of places and of drivers have no second page. */
export const MAX_LISTED = 100;

/** The API serves no timetable at all when there are more (boat-reads.ts). */
export const MAX_BOATS = 1000;

/** The database's own entry that the drivers belong to. No page shows it. */
export const DRIVERS_SLUG = "moto-taxi";

/**
 * A moto-taxi or motorrete driver: a person, with no position on the map and
 * no page as a place (D-31). An entry needs the record of the driver's yes
 * (docs/security/APPROVAL-LIST.md, privacy baseline), which stays in this
 * file. The rest is what the driver chose to tell.
 */
export const checkedServiceSchema = z
  .strictObject({
    slug: slugSchema,
    /** As the driver wants to be called, the same in every language. */
    name: text,
    vehicle: z.enum(VEHICLES),
    phone: servicePhoneSchema,
    /** The same number is on WhatsApp. */
    whatsapp: z.boolean().default(false),
    consent: z.strictObject({
      /** The day the driver said yes, aloud or in a message. */
      consentedAt: date,
      /** The role that asked and noted the answer, not a person's name. */
      recordedBy: text,
      /** What was agreed, such as "name and phone number on cotiju.app". */
      scope: text,
    }),
    hours: driverHoursSchema.optional(),
    area: driverAreaSchema.optional(),
    priceFrom: driverPriceSchema.optional(),
    payments: driverPaymentsSchema.default([]),
    ...provenance,
  })
  .refine((s) => !s.whatsapp || s.phone.startsWith("+"), {
    path: ["phone"],
    message: "a number on WhatsApp needs its country's code, such as +55",
  });
export type CheckedService = z.infer<typeof checkedServiceSchema>;

export const checkedContentSchema = z
  .strictObject({
    destination: destinationIdSchema,
    sample: z.boolean().default(false),
    /** Who visitors write to, and who answers for the site. */
    contact: siteContactSchema.optional(),
    places: z
      .array(checkedPlaceSchema)
      .min(1)
      .max(
        MAX_LISTED,
        `at most ${MAX_LISTED} places, because the API lists no more`,
      ),
    boats: z
      .array(checkedBoatSchema)
      .max(
        MAX_BOATS,
        `at most ${MAX_BOATS} boats, because the API reads no more`,
      )
      .default([]),
    /** The moto-taxi drivers. */
    services: z
      .array(checkedServiceSchema)
      .max(
        MAX_LISTED,
        `at most ${MAX_LISTED} drivers, because the API lists no more`,
      )
      .default([]),
  })
  .superRefine((file, ctx) => {
    if (!file.sample && file.contact === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["contact"],
        message: "visitors need someone to report a mistake to",
      });
    }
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
    file.places.forEach((place, index) => {
      if (place.slug !== DRIVERS_SLUG) return;
      ctx.addIssue({
        code: "custom",
        path: ["places", index, "slug"],
        message: `"${DRIVERS_SLUG}" is the database's own name for the drivers`,
      });
    });
    // The database keeps one timetable per route, operator and start date.
    const timetables = new Map<string, number>();
    file.boats.forEach((boat, index) => {
      const key = JSON.stringify([
        boat.from,
        boat.to,
        boat.operator,
        boat.validFrom,
      ]);
      const first = timetables.get(key);
      if (first === undefined) timetables.set(key, index);
      else {
        ctx.addIssue({
          code: "custom",
          path: ["boats", index],
          message: `the same route, operator and start date as boats.${first}`,
        });
      }
    });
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
    ? [
        ...parsed.data.places.flatMap((row, index) => [
          [`places.${index}.content`, row.content] as const,
          ...(row.howToGetThere !== undefined
            ? ([
                [`places.${index}.howToGetThere`, row.howToGetThere] as const,
              ] as const)
            : []),
          ...(row.tips !== undefined
            ? ([[`places.${index}.tips`, row.tips] as const] as const)
            : []),
          ...(row.photos ?? []).map(
            (photo, n) =>
              [`places.${index}.photos.${n}.alt`, photo.alt] as const,
          ),
        ]),
      ].flatMap(([path, text]) =>
        text[defaultLocale] === undefined
          ? [`${path}: needs text in ${defaultLocale}`]
          : [],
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
