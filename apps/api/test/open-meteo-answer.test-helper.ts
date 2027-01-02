// TEST-ONLY: Open-Meteo's answer as a schema, the definition that readAnswer
// (src/ingest/open-meteo.ts) is held to. The job itself reads the answer
// without it: the free plan counts the milliseconds (issue #305).
import { z } from "zod";

import { HOURLY_UNITS } from "../src/ingest/open-meteo";

const TIME_ZONE = "America/Belem";
const UTC_OFFSET_SECONDS = -10_800;
const HOUR_MS = 3_600_000;

/**
 * "2026-12-28T16:00", Belem wall time, as a UTC instant. Converted with the
 * offset the schema below insists on, never with the host's zone.
 */
const wallTime = z.string().transform((text, ctx) => {
  const asUtc = Date.parse(`${text}:00.000Z`);
  // The round trip refuses other notations and dates that do not exist.
  if (
    Number.isNaN(asUtc) ||
    new Date(asUtc).toISOString() !== `${text}:00.000Z`
  ) {
    ctx.addIssue({ code: "custom", message: "a local wall time" });
    return z.NEVER;
  }
  return asUtc - UTC_OFFSET_SECONDS * 1000;
});
const values = z.array(z.number().nullable());

const sameLength = (group: Record<string, readonly unknown[]>) =>
  new Set(Object.values(group).map((list) => list.length)).size === 1;

/** The raw answer. Fields we do not read may come and go. */
export const answerSchema = z.object({
  utc_offset_seconds: z.literal(UTC_OFFSET_SECONDS),
  timezone: z.literal(TIME_ZONE),
  hourly_units: z.object({
    time: z.literal("iso8601"),
    temperature_2m: z.literal(HOURLY_UNITS.temperature_2m),
    apparent_temperature: z.literal(HOURLY_UNITS.apparent_temperature),
    relative_humidity_2m: z.literal(HOURLY_UNITS.relative_humidity_2m),
    wind_speed_10m: z.literal(HOURLY_UNITS.wind_speed_10m),
    wind_direction_10m: z.literal(HOURLY_UNITS.wind_direction_10m),
    weather_code: z.literal(HOURLY_UNITS.weather_code),
    precipitation_probability: z.literal(
      HOURLY_UNITS.precipitation_probability,
    ),
    uv_index: z.literal(HOURLY_UNITS.uv_index),
  }),
  hourly: z
    .object({
      // Hour after hour: the shift below reads an hour's rain from the next
      // entry, which must be the next hour.
      time: z
        .array(wallTime)
        .refine(
          (times) =>
            times.every((at, i) => i === 0 || at - times[i - 1]! === HOUR_MS),
          "one entry per hour",
        ),
      temperature_2m: values,
      apparent_temperature: values,
      relative_humidity_2m: values,
      wind_speed_10m: values,
      wind_direction_10m: values,
      weather_code: values,
      precipitation_probability: values,
      uv_index: values,
    })
    .refine(sameLength, "arrays of one length"),
  daily_units: z.object({
    time: z.literal("iso8601"),
    sunrise: z.literal("iso8601"),
    sunset: z.literal("iso8601"),
  }),
  daily: z
    .object({
      time: z.array(z.iso.date()),
      sunrise: z.array(wallTime),
      sunset: z.array(wallTime),
    })
    .refine(sameLength, "arrays of one length"),
});
