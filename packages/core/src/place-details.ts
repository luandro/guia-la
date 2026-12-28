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
