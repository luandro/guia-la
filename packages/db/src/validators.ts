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

/**
 * Shape of weather_forecasts.payload (issue #228): our own shape, never the
 * provider's. The adapter reshapes an answer into this before it is stored.
 */
export type WeatherPayload = {
  /** One entry per forecast hour, oldest first. At most 192. */
  hours: {
    /**
     * UTC epoch ms on a whole hour. The entry holds the values of the hour
     * that STARTS at `at`: the provider labels rain and UV with the hour's
     * end, and the adapter shifts those.
     */
    at: number;
    /** °C. */
    temp_c: number;
    /** Apparent temperature, °C. */
    feels_c: number;
    /** Relative humidity, percent. */
    humidity: number;
    wind_kmh: number;
    /** Direction the wind comes FROM, in degrees: 0 and 360 are north. */
    wind_deg: number;
    /** The WMO weather code. */
    code: number;
    /** Chance of rain, percent. */
    rain_chance: number;
    /** UV index. */
    uv: number;
  }[];
  /** One entry per forecast day, oldest first. At most 8. */
  days: {
    /** Local calendar date, YYYY-MM-DD, in the destination's zone. */
    date: string;
    /** UTC epoch ms. */
    sunrise: number;
    /** UTC epoch ms. */
    sunset: number;
  }[];
};

/**
 * A UTC instant as the store holds it (isInstant, schema/columns.ts): a whole
 * positive epoch-ms number. The upper bound is the largest a Date holds.
 */
const instantSchema = z.number().int().min(1).max(8.64e15);

/**
 * Shape of weather_forecasts.payload, strict at every level: our own shape,
 * never the provider's, and every number bounded. The bounds catch impossible
 * values such as kelvin temperatures and out-of-range sentinels; they do not
 * establish units (88 as Fahrenheit fits temp_c, and a wind in m/s fits
 * wind_kmh), so the adapter must check the units the provider reports. A bad
 * answer never replaces the last good forecast.
 */
export const weatherPayloadSchema: z.ZodType<WeatherPayload> = z.strictObject({
  hours: z
    .array(
      z.strictObject({
        // A whole hour, never ten minutes past one.
        at: instantSchema.refine(
          (at) => at % 3_600_000 === 0,
          "a whole UTC hour",
        ),
        // -90..90 °C still holds the coldest and the hottest air ever
        // measured; a kelvin value is outside.
        temp_c: z.number().min(-90).max(90),
        feels_c: z.number().min(-90).max(90),
        humidity: z.number().int().min(0).max(100),
        // 0..500 km/h: no real wind reaches the top, an out-of-range value
        // such as a sentinel lies beyond it.
        wind_kmh: z.number().min(0).max(500),
        // 0 and 360 are both north.
        wind_deg: z.number().int().min(0).max(360),
        // The WMO weather codes run 0..99.
        code: z.number().int().min(0).max(99),
        rain_chance: z.number().int().min(0).max(100),
        // 0..50: the index's top class starts at 11, and no real index
        // reaches 50.
        uv: z.number().min(0).max(50),
      }),
    )
    .min(1)
    .max(192)
    .refine(
      (hours) =>
        hours.every((h, i) => i === 0 || h.at > (hours[i - 1]?.at ?? 0)),
      "hours must be strictly increasing, oldest first",
    ),
  days: z
    .array(
      z
        .strictObject({
          // A real calendar date: 2026-02-30 is refused.
          date: z.iso.date(),
          // Any whole instant, not only whole hours: 05:58 is a real sunrise.
          sunrise: instantSchema,
          sunset: instantSchema,
        })
        .superRefine((d, ctx) => {
          if (d.sunrise >= d.sunset) {
            ctx.addIssue({
              code: "custom",
              path: ["sunset"],
              message: "sunrise must be before sunset",
            });
          }
          // Near this date's UTC midnight (a day's sun stays within it, and
          // the destination is at most a few hours off UTC); epoch seconds
          // are millions of hours away.
          const midnight = Date.parse(`${d.date}T00:00:00Z`);
          for (const field of ["sunrise", "sunset"] as const) {
            if (Math.abs(d[field] - midnight) > 36 * 3_600_000) {
              ctx.addIssue({
                code: "custom",
                path: [field],
                message: `${field} must be within 36 hours of ${d.date}'s UTC midnight`,
              });
            }
          }
        }),
    )
    .min(1)
    .max(8)
    .refine(
      (days) =>
        days.every((d, i) => i === 0 || d.date > (days[i - 1]?.date ?? "")),
      "days must be strictly increasing, oldest first",
    ),
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
/** A number in a range; the comparison refuses NaN by itself. */
const within = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && value >= min && value <= max;
const wholeWithin = (
  value: unknown,
  min: number,
  max: number,
): value is number => Number.isSafeInteger(value) && within(value, min, max);
const isInstantMs = (value: unknown): value is number =>
  wholeWithin(value, 1, 8.64e15);

const HOUR_MS = 3_600_000;
const HOUR_FIELDS = [
  "at",
  "temp_c",
  "feels_c",
  "humidity",
  "wind_kmh",
  "wind_deg",
  "code",
  "rain_chance",
  "uv",
];
const DAY_FIELDS = ["date", "sunrise", "sunset"];

/** An object whose own fields are exactly these. */
const hasOnly = (
  value: unknown,
  fields: readonly string[],
): value is Record<string, unknown> =>
  isRecord(value) &&
  Object.keys(value).length === fields.length &&
  Object.keys(value).every((key) => fields.includes(key));

function readHour(h: unknown): WeatherPayload["hours"][number] | null {
  if (!hasOnly(h, HOUR_FIELDS)) return null;
  const { at, temp_c, feels_c, humidity, wind_kmh, wind_deg } = h;
  const { code, rain_chance, uv } = h;
  return isInstantMs(at) &&
    at % HOUR_MS === 0 &&
    within(temp_c, -90, 90) &&
    within(feels_c, -90, 90) &&
    wholeWithin(humidity, 0, 100) &&
    within(wind_kmh, 0, 500) &&
    wholeWithin(wind_deg, 0, 360) &&
    wholeWithin(code, 0, 99) &&
    wholeWithin(rain_chance, 0, 100) &&
    within(uv, 0, 50)
    ? {
        at,
        temp_c,
        feels_c,
        humidity,
        wind_kmh,
        wind_deg,
        code,
        rain_chance,
        uv,
      }
    : null;
}

/** "2026-12-06", no more: a Date also reads years of more than four digits. */
const DATE_LENGTH = 10;

function readDay(d: unknown): WeatherPayload["days"][number] | null {
  if (!hasOnly(d, DAY_FIELDS)) return null;
  const { date, sunrise, sunset } = d;
  if (typeof date !== "string" || date.length !== DATE_LENGTH) return null;
  const midnight = Date.parse(`${date}T00:00:00.000Z`);
  // The round trip refuses other notations and dates that do not exist.
  return !Number.isNaN(midnight) &&
    new Date(midnight).toISOString() === `${date}T00:00:00.000Z` &&
    isInstantMs(sunrise) &&
    isInstantMs(sunset) &&
    sunrise < sunset &&
    Math.abs(sunrise - midnight) <= 36 * HOUR_MS &&
    Math.abs(sunset - midnight) <= 36 * HOUR_MS
    ? { date, sunrise, sunset }
    : null;
}

/**
 * A copy of the forecast in a stored or a new payload, made of the checked
 * values alone, or null when it is not in the shape of weatherPayloadSchema.
 * The same rules as the schema, written out: the free plan allows a run or a
 * request 10 ms, and the schema's first use in a fresh Worker takes much of
 * that (issue #305). The schema stays the definition; weather-read.test.ts
 * holds the two together, so change both.
 */
export function readWeatherPayload(value: unknown): WeatherPayload | null {
  if (!hasOnly(value, ["hours", "days"])) return null;
  const { hours, days } = value;
  if (!Array.isArray(hours) || !wholeWithin(hours.length, 1, 192)) return null;
  if (!Array.isArray(days) || !wholeWithin(days.length, 1, 8)) return null;
  const read: WeatherPayload = { hours: [], days: [] };
  let hourBefore = 0;
  // By index: a list's own iterator could leave slots out.
  for (let i = 0; i < hours.length; i++) {
    const hour = readHour(hours[i]);
    if (hour === null || hour.at <= hourBefore) return null;
    hourBefore = hour.at;
    read.hours.push(hour);
  }
  let dateBefore = "";
  for (let i = 0; i < days.length; i++) {
    const day = readDay(days[i]);
    if (day === null || day.date <= dateBefore) return null;
    dateBefore = day.date;
    read.days.push(day);
  }
  return read;
}

/**
 * weather.store refused a forecast that is not in the shape above. A class of
 * its own, so that the weather job can tell it from a failing database.
 */
export class InvalidForecastError extends RangeError {}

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
