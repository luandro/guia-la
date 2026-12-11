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

/**
 * Shape of tide_observations.points (the column only checks a non-empty array
 * of objects): UTC epoch-ms instants, strictly increasing, finite heights.
 */
export const tidePointsSchema = z
  .array(
    z.object({
      at: z.number().int().positive(),
      height_m: z.number().finite(),
    }),
  )
  .min(1)
  .refine(
    (pts) => pts.every((p, i) => i === 0 || p.at > (pts[i - 1]?.at ?? 0)),
    "points must be strictly increasing in time",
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

/**
 * A published place needs real content in the destination's default locale
 * (the API falls back to it, D-14). A draft may hold translations only.
 */
export const publishablePlaceSchema = z
  .object({
    status: z.enum(["draft", "published"]),
    defaultLocale: localeSchema,
    content: placeContentSchema,
  })
  .refine(
    (p) => p.status === "draft" || p.content[p.defaultLocale] !== undefined,
    {
      path: ["content"],
      message: "published place needs default-locale content",
    },
  );

/**
 * What the destinations CHECKs cannot say alone: SQLite forbids subqueries in
 * CHECK, so "default_locale is in locales" is enforced there with instr() and
 * here with the real array.
 */
export const destinationRowSchema = z
  .object({
    defaultLocale: localeSchema,
    locales: z
      .array(localeSchema)
      .min(1)
      .refine((l) => new Set(l).size === l.length, "locales must be unique"),
    timeZone: ianaZoneSchema,
    flags: flagsSchema,
  })
  .refine((d) => d.locales.includes(d.defaultLocale), {
    path: ["defaultLocale"],
    message: "default locale must be one of locales",
  });
