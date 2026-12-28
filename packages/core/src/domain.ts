import { z } from "zod";

import { destinationIdSchema } from "./identity";
import { localizedNoteSchema, placeOffersSchema } from "./place-details";
import { isSlug } from "./slug";

/**
 * Domain types and zod schemas for the Places journey (D-14/D-15).
 *
 * The schemas are the single authority for the fixture contract
 * (packages/fixtures/<dest>/*.json). The loader in @guia-la/fixtures parses
 * every JSON file with them; nothing else reads fixtures directly.
 */

/** The six UI locales every catalog and route must cover (D-14). */
export const UI_LOCALES = ["en", "pt-BR", "es", "fr", "nl", "de"] as const;

export type Locale = (typeof UI_LOCALES)[number];

export const localeSchema = z.enum(UI_LOCALES);

/** A minimal Result: malformed fixture data returns a value, never throws. */
export type Result<T> =
  { ok: true; value: T } | { ok: false; error: { message: string } };

/** Who answers for a destination's guide: a role or organization. */
export const siteContactSchema = z.strictObject({
  name: z.string().trim().min(1),
  email: z.email(),
});
export type SiteContact = z.infer<typeof siteContactSchema>;

export const destinationSchema = z
  .object({
    id: destinationIdSchema,
    name: z.string().min(1),
    defaultLocale: localeSchema,
    // IANA zone. cotijuba is America/Belem. serra is America/Sao_Paulo: a
    // SYNTHETIC ASSUMPTION (the fixture has no real data); owner to confirm
    // (docs/human-todo.md).
    timeZone: z.string().refine((zone) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: zone });
        return true;
      } catch {
        return false;
      }
    }, "IANA time zone"),
    locales: z
      .array(localeSchema)
      .min(1)
      .refine((l) => new Set(l).size === l.length, "locales must be unique"),
    /** "synthetic" for the fixtures; every place must then be one too. */
    source: z.string().min(1),
    /** Absent for the fixtures. */
    contact: siteContactSchema.optional(),
  })
  .refine((d) => d.locales.includes(d.defaultLocale), {
    path: ["defaultLocale"],
    message: "default locale must be one of locales",
  });

export type Destination = z.infer<typeof destinationSchema>;

export const CATEGORY_IDS = [
  "beach",
  "restaurant",
  "stay",
  "waterfall",
  "trail",
  "culture",
  "attraction",
  "service",
] as const;

export type CategoryId = (typeof CATEGORY_IDS)[number];

/** Category labels exist in all six locales (fixture contract). */
export const categorySchema = z.object({
  id: z.enum(CATEGORY_IDS),
  label: z.object({
    en: z.string().min(1),
    "pt-BR": z.string().min(1),
    es: z.string().min(1),
    fr: z.string().min(1),
    nl: z.string().min(1),
    de: z.string().min(1),
  }),
});

export type Category = z.infer<typeof categorySchema>;

export const contentFieldSchema = z.enum(["name", "summary"]);

export const reviewedFieldsSchema = z
  .partialRecord(
    localeSchema,
    z
      .array(contentFieldSchema)
      .min(1)
      .max(2)
      .refine(
        (fields) => new Set(fields).size === fields.length,
        "each field may be reviewed once",
      ),
  )
  .refine((review) => Object.keys(review).length > 0, "at least one locale");

export type ReviewedFields = z.infer<typeof reviewedFieldsSchema>;

export const machineTranslatedFieldsSchema = z.strictObject({
  name: z.boolean(),
  summary: z.boolean(),
});

export const contentEntrySchema = z
  .object({
    name: z.string().min(1),
    summary: z.string().min(1),
    machineTranslated: z.boolean(),
    machineTranslatedFields: machineTranslatedFieldsSchema.optional(),
  })
  .refine(
    ({ machineTranslated, machineTranslatedFields }) =>
      machineTranslatedFields === undefined ||
      machineTranslated ===
        (machineTranslatedFields.name || machineTranslatedFields.summary),
    { path: ["machineTranslated"], message: "must match the field flags" },
  );

export type ContentEntry = z.infer<typeof contentEntrySchema>;

const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD")
  .refine(isCalendarDate, "real calendar date");

/** A photo of a place, served by the site at /photos/<file> (D-30 d). */
export const placePhotoSchema = z.strictObject({
  file: z
    .string()
    .regex(/^[a-z0-9][a-z0-9_-]*\.(jpg|jpeg|png|webp)$/, "a plain file name"),
  width: z.int().positive(),
  height: z.int().positive(),
  /** What the photo shows, for someone who can't see it. */
  alt: z
    .partialRecord(localeSchema, z.string().trim().min(1))
    .refine((alt) => Object.keys(alt).length > 0, "at least one locale"),
  /** The author, as they want to be named. */
  credit: z.string().trim().min(1),
  license: z.string().trim().min(1),
  sourceUrl: z.url({ protocol: /^https?$/ }).optional(),
  checkedAt: calendarDateSchema,
});
export type PlacePhoto = z.infer<typeof placePhotoSchema>;

/** The most photos one place shows. */
export const MAX_PLACE_PHOTOS = 2;

const FIXTURE_ID = /^fx-[a-z]+-\d{3}$/;

/** Per-place localized content; the default locale entry is always present. */
const placeFields = z.object({
  id: z.string().min(1),
  slug: z.string().refine(isSlug, "kebab-case ascii slug"),
  category: z.enum(CATEGORY_IDS),
  location: z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
  /** "synthetic" for a fixture, otherwise who the information comes from. */
  source: z.string().trim().min(1),
  sourceUrl: z.url({ protocol: /^https?$/ }).optional(),
  license: z.string().trim().min(1).optional(),
  photos: z.array(placePhotoSchema).max(MAX_PLACE_PHOTOS).optional(),
  // Regex shape plus a calendar round-trip: "2026-02-31" matches the regex
  // but is not a real date, and the detail page renders new Date(y, m-1, d),
  // which rolls it forward silently. UTC so the round-trip cannot drift by
  // a timezone offset.
  verifiedAt: calendarDateSchema,
  // zod 4 note: z.record with an enum key requires every key; locales are
  // optional per place (fixture contract), so this is a partial record.
  content: z
    .partialRecord(localeSchema, contentEntrySchema)
    .refine(
      (content) => Object.keys(content).length > 0,
      "at least one locale entry",
    ),
  offers: placeOffersSchema.optional(),
  howToGetThere: localizedNoteSchema.optional(),
  tips: localizedNoteSchema.optional(),
});

/**
 * A fixture carries a fixture id; a checked place carries where it came from
 * and on what terms, so neither can pass for the other.
 */
export const placeSchema = placeFields.superRefine((place, ctx) => {
  const synthetic = place.source === "synthetic";
  if (synthetic !== FIXTURE_ID.test(place.id)) {
    ctx.addIssue({
      code: "custom",
      path: ["id"],
      message: synthetic
        ? "fixture id fx-<dest>-NNN"
        : "a checked place can't have a fixture id",
    });
  }
  if (synthetic) return;
  for (const field of ["sourceUrl", "license"] as const) {
    if (place[field] === undefined) {
      ctx.addIssue({
        code: "custom",
        path: [field],
        message: `a checked place needs its ${field}`,
      });
    }
  }
});

export type Place = z.infer<typeof placeSchema>;

/**
 * "2026-02-31" is regex-shaped but not a real date: round-trip it.
 *
 * Exported for the boat/tide fixture schemas (schedule.ts), which validate
 * their own date and local-wall-time fields; the fixture contract has one
 * calendar-date rule, not two.
 */
export function isCalendarDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** A fully loaded destination: the three fixture files, validated together. */
export interface DestinationData {
  destination: Destination;
  categories: Category[];
  places: Place[];
}
