import { z } from "zod";

import { destinationIdSchema } from "./identity";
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

export const destinationSchema = z.object({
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
  // D-14 requires every UI locale for catalogs and routes; destination content
  // locales are a separate, deliberate policy, so .min(1) stays (a destination
  // may declare just one supported content locale) until a recorded decision
  // tightens it.
  locales: z.array(localeSchema).min(1),
  source: z.literal("synthetic"),
});

export type Destination = z.infer<typeof destinationSchema>;

export const CATEGORY_IDS = [
  "beach",
  "restaurant",
  "stay",
  "waterfall",
  "trail",
] as const;

export type CategoryId = (typeof CATEGORY_IDS)[number];

/** Category labels exist in all six locales (fixture contract). */
export const categorySchema = z.object({
  id: z.enum(CATEGORY_IDS),
  label: z.record(localeSchema, z.string().min(1)),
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

/** Per-place localized content; the default locale entry is always present. */
export const placeSchema = z.object({
  id: z.string().regex(/^fx-[a-z]+-\d{3}$/, "fixture id fx-<dest>-NNN"),
  slug: z.string().refine(isSlug, "kebab-case ascii slug"),
  category: z.enum(CATEGORY_IDS),
  location: z.object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }),
  source: z.literal("synthetic"),
  // Regex shape plus a calendar round-trip: "2026-02-31" matches the regex
  // but is not a real date, and the detail page renders new Date(y, m-1, d),
  // which rolls it forward silently. UTC so the round-trip cannot drift by
  // a timezone offset.
  verifiedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD")
    .refine(isCalendarDate, "real calendar date"),
  // zod 4 note: z.record with an enum key requires every key; locales are
  // optional per place (fixture contract), so this is a partial record.
  content: z
    .partialRecord(localeSchema, contentEntrySchema)
    .refine(
      (content) => Object.keys(content).length > 0,
      "at least one locale entry",
    ),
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
