import { z } from "zod";

import { isBlank } from "./text";

const UI_LOCALE_LIST = ["en", "pt-BR", "es", "fr", "nl", "de"] as const;
const noteLocaleSchema = z.enum(UI_LOCALE_LIST);

/**
 * Fixed list of things a place can offer (issue #222). Names live in the six
 * UI locale catalogs under `offers.<id>`. `card` and `pix` match PAYMENTS in
 * `driver.ts`; `stay` matches CATEGORY_IDS in `domain.ts`.
 */
export const PLACE_OFFERS = [
  "food",
  "drinks",
  "toilets",
  "shower",
  "shade",
  "parking",
  "stay",
  "wheelchair",
  "card",
  "pix",
] as const;

export type PlaceOffer = (typeof PLACE_OFFERS)[number];

export const placeOfferSchema = z.enum(PLACE_OFFERS);

export const placeOffersSchema = z
  .array(placeOfferSchema)
  .max(PLACE_OFFERS.length)
  .refine(
    (list) => new Set(list).size === list.length,
    "an offering is repeated",
  );

/**
 * Optional localized plain text for place notes (`howToGetThere`, `tips`).
 * Every provided entry must be non-blank; at least one locale must be present.
 */
export const localizedNoteSchema = z
  .partialRecord(
    noteLocaleSchema,
    z
      .string()
      .trim()
      .refine((value) => !isBlank(value), "is blank"),
  )
  .refine((map) => Object.keys(map).length > 0, "at least one locale");

export type LocalizedNote = z.infer<typeof localizedNoteSchema>;

/**
 * Optional structured details stored in `places.details` (migration 0005),
 * kept outside `places.content` so an older version of the site still reads
 * and writes `places.content` without seeing unknown keys.
 */
export const placeDetailsSchema = z.strictObject({
  offers: placeOffersSchema.optional(),
  howToGetThere: localizedNoteSchema.optional(),
  tips: localizedNoteSchema.optional(),
});

export type PlaceDetails = z.infer<typeof placeDetailsSchema>;

const KNOWN_DETAIL_KEYS = new Set(["offers", "howToGetThere", "tips"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Lenient reader for `places.details` rows already stored in D1. Keeps
 * `placeDetailsSchema` strict for content-file validation, while allowing an
 * older build after `launch:back` to keep serving places whose details hold
 * future offer IDs, keys, or locales (just omitting the unknown entries).
 */
export function parseStoredPlaceDetails(raw: unknown): {
  details: PlaceDetails;
  stripped: boolean;
} {
  if (!isRecord(raw)) return { details: {}, stripped: true };

  let stripped = Object.keys(raw).some((key) => !KNOWN_DETAIL_KEYS.has(key));
  const details: PlaceDetails = {};

  if (raw.offers !== undefined) {
    if (!Array.isArray(raw.offers)) {
      stripped = true;
    } else {
      const seen = new Set<PlaceOffer>();
      const validOffers: PlaceOffer[] = [];
      for (const item of raw.offers) {
        const parsed = placeOfferSchema.safeParse(item);
        if (!parsed.success || seen.has(parsed.data)) {
          stripped = true;
          continue;
        }
        seen.add(parsed.data);
        validOffers.push(parsed.data);
      }
      if (validOffers.length > 0) details.offers = validOffers;
    }
  }

  for (const field of ["howToGetThere", "tips"] as const) {
    const value = raw[field];
    if (value === undefined) continue;
    if (!isRecord(value)) {
      stripped = true;
      continue;
    }
    const valid: LocalizedNote = {};
    for (const [locale, text] of Object.entries(value)) {
      const parsedLocale = noteLocaleSchema.safeParse(locale);
      if (!parsedLocale.success || typeof text !== "string") {
        stripped = true;
        continue;
      }
      const trimmed = text.trim();
      if (isBlank(trimmed)) {
        stripped = true;
        continue;
      }
      valid[parsedLocale.data] = trimmed;
    }
    if (Object.keys(valid).length > 0) details[field] = valid;
    else stripped = true;
  }

  return { details, stripped };
}
