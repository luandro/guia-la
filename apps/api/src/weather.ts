// Pure weather logic (issue #228). No database, no clock: the caller passes the
// stored row, the instant and the destination's IANA zone. A forecast answers
// for 3 hours after its fetch; after that, or when it cannot be trusted, the
// answer says why and carries no number.
import type { WeatherData } from "@guia-la/contracts";
import { readWeatherPayload } from "@guia-la/db";
import type { WeatherPayload } from "@guia-la/db";

import { addDays, localInstant, localParts } from "./boats";

type Available = Extract<WeatherData, { data_available: true }>;
type Unavailable = Extract<WeatherData, { data_available: false }>;
type StoredHour = WeatherPayload["hours"][number];

/** The columns of weather_forecasts an answer is made of. */
export interface StoredForecast {
  source: string;
  fetchedAt: Date | null;
  payload: unknown;
  /** Of the latest attempt, which may be newer than the forecast. */
  status: "ok" | "failed";
}

const HOUR_MS = 3_600_000;
/** A forecast is shown up to this age, and not 1 ms longer. */
export const MAX_FORECAST_AGE_MS = 3 * HOUR_MS;
/** Hours listed after the current one. */
const HOURS_AHEAD = 24;
/** Days listed after today. */
const DAYS_AHEAD = 5;
/** From this chance on, rain is likely. */
const RAIN_LIKELY = 50;
/** WMO code: overcast. */
const OVERCAST = 3;

/**
 * The credit of each stored source, so that no page names a provider. A source
 * that is not listed cannot be credited, so its forecast is not served.
 */
const CREDITS: ReadonlyMap<string, Available["source"]> = new Map([
  [
    "open-meteo",
    {
      name: "Open-Meteo",
      url: "https://open-meteo.com/",
      license: "CC BY 4.0",
      license_url: "https://creativecommons.org/licenses/by/4.0/",
    },
  ],
  // Written only by the local browser tests' seed (tools/local-api).
  [
    "Synthetic weather provider",
    {
      name: "Synthetic weather provider",
      url: "https://example.invalid/synthetic",
      license: "CC0 1.0",
      license_url: "https://creativecommons.org/publicdomain/zero/1.0/",
    },
  ],
]);

/** The first instant after `at` with another current hour. */
export const nextFullHour = (at: Date): Date =>
  new Date((Math.floor(at.getTime() / HOUR_MS) + 1) * HOUR_MS);

/** Drizzle, rain, showers and thunderstorms among the WMO codes. */
const isRain = (code: number) =>
  (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;

/** The code most hours have (the earliest of equals), or undefined. */
function mostFrequent(hours: StoredHour[]): number | undefined {
  const counts = new Map<number, number>();
  for (const { code } of hours) counts.set(code, (counts.get(code) ?? 0) + 1);
  let best: number | undefined;
  for (const [code, count] of counts) {
    if (best === undefined || count > (counts.get(best) ?? 0)) best = code;
  }
  return best;
}

type Sun = WeatherPayload["days"][number];
/** Whether the sun is up at the middle of the hour, so for most of it. */
const isDaylight = (at: number, sun: Sun) =>
  at + HOUR_MS / 2 >= sun.sunrise && at + HOUR_MS / 2 < sun.sunset;

/**
 * One code for the day: that of the likely rain hour with the highest chance,
 * else the most frequent one by daylight. Rain that is not likely never names
 * the day; if every hour has such a code, the day is overcast.
 */
function dayCode(hours: StoredHour[], sun: Sun): number {
  let rain: StoredHour | undefined;
  for (const h of hours) {
    if (h.rain_chance < RAIN_LIKELY || !isRain(h.code)) continue;
    if (rain === undefined || h.rain_chance > rain.rain_chance) rain = h;
  }
  if (rain !== undefined) return rain.code;
  const dry = hours.filter((h) => !isRain(h.code));
  return (
    mostFrequent(dry.filter((h) => isDaylight(h.at, sun))) ??
    mostFrequent(dry) ??
    OVERCAST
  );
}

/** The current hour and the next ones, up to the first gap. */
function hoursFrom(
  current: number,
  payload: WeatherPayload,
  suns: Map<string, Sun>,
  zone: string,
): Available["hours"] {
  const hours: Available["hours"] = [];
  const first = payload.hours.findIndex((h) => h.at === current);
  if (first === -1) return hours;
  for (const h of payload.hours.slice(first, first + 1 + HOURS_AHEAD)) {
    const { date, time } = localParts(new Date(h.at), zone);
    const sun = suns.get(date);
    // Without its day's sun, nothing tells whether the hour is dark.
    if (h.at !== current + hours.length * HOUR_MS || sun === undefined) break;
    const { at, ...values } = h;
    hours.push({
      at: new Date(at).toISOString(),
      local_time: time,
      ...values,
      is_day: isDaylight(at, sun),
    });
  }
  return hours;
}

/** Today and the next days, without those that miss an hour or their sun. */
function daysFrom(
  today: string,
  payload: WeatherPayload,
  suns: Map<string, Sun>,
  zone: string,
): Available["days"] {
  const days: Available["days"] = [];
  for (let n = 0; n <= DAYS_AHEAD; n++) {
    const date = addDays(today, n);
    const sun = suns.get(date);
    const start = localInstant(date, "00:00", zone)?.getTime();
    const end = localInstant(addDays(date, 1), "00:00", zone)?.getTime();
    if (sun === undefined || start === undefined || end === undefined) continue;
    const hours = payload.hours.filter((h) => h.at >= start && h.at < end);
    // Stored hours are whole and distinct, so counting them finds any gap.
    if (hours.length === 0 || hours.length !== (end - start) / HOUR_MS) {
      continue;
    }
    const temps = hours.map((h) => h.temp_c);
    days.push({
      date,
      high_c: Math.max(...temps),
      low_c: Math.min(...temps),
      rain_chance: Math.max(...hours.map((h) => h.rain_chance)),
      code: dayCode(hours, sun),
      sunrise: new Date(sun.sunrise).toISOString(),
      sunset: new Date(sun.sunset).toISOString(),
    });
  }
  return days;
}

/**
 * Whether resolveWeather could answer from this forecast at an instant: it
 * holds the present hour and the sun of that hour's day.
 */
export function coversPresent(
  payload: WeatherPayload,
  at: Date,
  zone: string,
): boolean {
  const current = nextFullHour(at).getTime() - HOUR_MS;
  const { date } = localParts(new Date(current), zone);
  return (
    payload.hours.some((h) => h.at === current) &&
    payload.days.some((d) => d.date === date)
  );
}

/**
 * What can honestly be said about the weather at an instant.
 *
 * - No attempt yet: no_forecast. Only failed attempts: provider_failed.
 * - Fetched after the instant: invalid, and no good fetch is claimed.
 * - Older than MAX_FORECAST_AGE_MS: provider_failed when the latest attempt
 *   failed, else stale. A failed attempt never hides a younger forecast.
 * - Not in the stored shape, of a source nobody can credit, or without the
 *   current hour: invalid.
 */
export function resolveWeather(input: {
  at: Date;
  zone: string;
  row: StoredForecast | null;
}): { data: WeatherData; validUntil: Date } {
  const { at, zone, row } = input;
  const now = at.getTime();
  const localDate = localParts(at, zone).date;
  const nextHour = nextFullHour(at);
  const unavailable = (
    reason: Unavailable["reason"],
    lastGood: Date | null,
  ) => ({
    data: {
      data_available: false as const,
      reason,
      timezone: zone,
      local_date: localDate,
      last_good_fetch_at: lastGood?.toISOString() ?? null,
    },
    validUntil: nextHour,
  });

  if (row === null) return unavailable("no_forecast", null);
  const { fetchedAt } = row;
  if (fetchedAt === null) return unavailable("provider_failed", null);
  if (fetchedAt.getTime() > now) return unavailable("invalid", null);
  const expiresAt = new Date(fetchedAt.getTime() + MAX_FORECAST_AGE_MS);
  if (now > expiresAt.getTime()) {
    return unavailable(
      row.status === "failed" ? "provider_failed" : "stale",
      fetchedAt,
    );
  }

  const source = CREDITS.get(row.source);
  const payload = readWeatherPayload(row.payload);
  if (source === undefined || payload === null) {
    return unavailable("invalid", fetchedAt);
  }
  const suns = new Map(payload.days.map((d) => [d.date, d]));
  const current = nextHour.getTime() - HOUR_MS;
  const hours = hoursFrom(current, payload, suns, zone);
  if (hours.length === 0) return unavailable("invalid", fetchedAt);
  return {
    data: {
      data_available: true,
      timezone: zone,
      local_date: localDate,
      source,
      fetched_at: fetchedAt.toISOString(),
      expires_at: expiresAt.toISOString(),
      hours,
      days: daysFrom(localDate, payload, suns, zone),
    },
    validUntil: expiresAt < nextHour ? expiresAt : nextHour,
  };
}
