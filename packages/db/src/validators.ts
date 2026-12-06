import { contentEntrySchema, localeSchema } from "@guia-la/core";
import { z } from "zod";

/** Shape of places.content (the column only checks json_valid). */
export const placeContentSchema = z
  .partialRecord(localeSchema, contentEntrySchema)
  .refine((c) => Object.keys(c).length > 0, "at least one locale entry");

/** Shape of categories.label and media.alt. */
export const localizedTextSchema = z.partialRecord(
  localeSchema,
  z.object({ text: z.string().min(1), machineTranslated: z.boolean() }),
);

/** A real IANA zone, as the runtime's ICU knows it. */
export const ianaZoneSchema = z.string().refine((zone) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}, "IANA time zone");

export const flagsSchema = z.record(z.string(), z.boolean());

export const publishablePlaceSchema = z
  .any()
  .refine(() => false, "not implemented");
export const destinationRowSchema = z
  .any()
  .refine(() => false, "not implemented");
