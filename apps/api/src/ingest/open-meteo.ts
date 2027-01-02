// The Open-Meteo adapter behind the WeatherProvider boundary (issue #228):
// one request for one fixed point, a strict check of the raw answer, and its
// reshaping into our hours. No key, and nothing about a visitor or the guide.
import type { WeatherPayload } from "@guia-la/db";

import type {
  WeatherPoint,
  WeatherProvider,
  WeatherResult,
} from "./weather-provider";

const FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
const FORECAST_DAYS = 7;
const TIME_ZONE = "America/Belem";
const UTC_OFFSET_SECONDS = -10_800;
const HOUR_MS = 3_600_000;

/** The most an answer may weigh; a real one is about 10 kB. */
export const MAX_WEATHER_BYTES = 64 * 1024;
/** Fewer whole hours than this are no forecast worth replacing one with. */
const MIN_HOURS = 48;

// 8 hourly and 2 daily variables: with more than 10, Open-Meteo counts the
// request as more than one call. Daily high and low come from the hours.
/** The unit each hourly variable is asked for, and must be answered, in. */
export const HOURLY_UNITS = {
  temperature_2m: "°C",
  apparent_temperature: "°C",
  relative_humidity_2m: "%",
  wind_speed_10m: "km/h",
  wind_direction_10m: "°",
  weather_code: "wmo code",
  precipitation_probability: "%",
  uv_index: "",
} as const;
const DAILY = ["sunrise", "sunset"] as const;

type Variable = keyof typeof HOURLY_UNITS;
const VARIABLES = Object.keys(HOURLY_UNITS) as Variable[];
type Values = (number | null)[];

/** The parts of a raw answer that we use, with wall times as UTC instants. */
interface Answer {
  hourly: Record<Variable, Values> & { time: number[] };
  daily: { time: string[]; sunrise: number[]; sunset: number[] };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The instant a UTC text names, or NaN for another notation or no real date. */
function exactUtc(text: string): number {
  const at = Date.parse(text);
  return !Number.isNaN(at) && new Date(at).toISOString() === text ? at : NaN;
}

/**
 * A list of "2026-12-28T16:00", Belem wall time, as UTC instants, or null.
 * Converted with the offset that readAnswer insists on, never with the host's
 * zone.
 */
function instants(list: unknown): number[] | null {
  if (!Array.isArray(list)) return null;
  const out: number[] = [];
  for (const text of list as unknown[]) {
    if (typeof text !== "string") return null;
    const at = exactUtc(`${text}:00.000Z`);
    if (Number.isNaN(at)) return null;
    out.push(at - UTC_OFFSET_SECONDS * 1000);
  }
  return out;
}

const isValues = (list: unknown, length: number): list is Values =>
  Array.isArray(list) &&
  list.length === length &&
  list.every((value) => value === null || Number.isFinite(value));

/** "2026-12-28", no more: a Date also reads years of more than four digits. */
const DATE_LENGTH = 10;

const isDates = (list: unknown, length: number): list is string[] =>
  Array.isArray(list) &&
  list.length === length &&
  list.every(
    (date) =>
      typeof date === "string" &&
      date.length === DATE_LENGTH &&
      !Number.isNaN(exactUtc(`${date}T00:00:00.000Z`)),
  );

/**
 * The hours and days of a raw answer, or null when it is not what was asked
 * for. Fields we do not read may come and go. Written out instead of a schema:
 * the free plan allows a run 10 ms, and a schema's first use in a fresh Worker
 * alone takes that long (issue #305). The schema lives on in
 * test/open-meteo-answer.test-helper.ts, and weather-cpu.test.ts holds the two
 * to the same verdict.
 */
export function readAnswer(raw: unknown): Answer | null {
  if (
    !isRecord(raw) ||
    raw.utc_offset_seconds !== UTC_OFFSET_SECONDS ||
    raw.timezone !== TIME_ZONE
  ) {
    return null;
  }
  const { hourly_units, hourly, daily_units, daily } = raw;
  if (
    !isRecord(hourly_units) ||
    !isRecord(hourly) ||
    !isRecord(daily_units) ||
    !isRecord(daily) ||
    hourly_units.time !== "iso8601" ||
    daily_units.time !== "iso8601" ||
    DAILY.some((name) => daily_units[name] !== "iso8601")
  ) {
    return null;
  }
  const time = instants(hourly.time);
  // Hour after hour: toPayload reads an hour's rain from the next entry, which
  // must be the next hour.
  if (
    time === null ||
    time.some((at, i) => i > 0 && at - time[i - 1]! !== HOUR_MS)
  ) {
    return null;
  }
  const lists: Partial<Record<Variable, Values>> = {};
  for (const name of VARIABLES) {
    const list = hourly[name];
    if (
      hourly_units[name] !== HOURLY_UNITS[name] ||
      !isValues(list, time.length)
    ) {
      return null;
    }
    lists[name] = list;
  }
  const sunrise = instants(daily.sunrise);
  const sunset = instants(daily.sunset);
  if (
    sunrise === null ||
    sunset?.length !== sunrise.length ||
    !isDates(daily.time, sunrise.length)
  ) {
    return null;
  }
  return {
    hourly: { time, ...(lists as Record<Variable, Values>) },
    daily: { time: daily.time, sunrise, sunset },
  };
}

/**
 * The values before the empty tail, or null when a value follows an empty one:
 * that is a hole, not a forecast that ends early.
 */
function withoutTail(list: readonly (number | null)[]): number[] | null {
  const end = list.indexOf(null);
  if (end === -1) return list as number[];
  return list.slice(end).every((value) => value === null)
    ? (list.slice(0, end) as number[])
    : null;
}

/** WMO codes from here up say that something falls: drizzle to thunderstorm. */
const FIRST_FALLING = 50;

/**
 * The code of the hour between two entries. Open-Meteo's docs: "Instant for
 * clouds and fog, preceding hour for precipitation" (read 2026-12-29). So a
 * falling code belongs to the hour that ends at its entry, and a sky code to
 * the moment of its own. When rain that is over fills the first entry, the
 * sky at the end is the only one known.
 */
const codeBetween = (start: number, end: number): number =>
  end < FIRST_FALLING && start < FIRST_FALLING ? start : end;

/** A raw answer in our shape, or null when it is not what was asked for. */
function toPayload(raw: unknown): WeatherPayload | null {
  const answer = readAnswer(raw);
  if (answer === null) return null;
  const { hourly, daily } = answer;
  const temp = withoutTail(hourly.temperature_2m);
  const feels = withoutTail(hourly.apparent_temperature);
  const humidity = withoutTail(hourly.relative_humidity_2m);
  const windSpeed = withoutTail(hourly.wind_speed_10m);
  const windFrom = withoutTail(hourly.wind_direction_10m);
  // Rain chance and UV describe the hour that ENDS at their entry. Without
  // their first entry they line up with the hour that starts: the hour from
  // 16:00 gets the values of the 17:00 entry, and the last hour, which has no
  // successor, falls away. The code needs both of its entries.
  const codes = withoutTail(hourly.weather_code);
  const code = codes?.slice(1).map((end, i) => codeBetween(codes[i]!, end));
  const rain = withoutTail(hourly.precipitation_probability.slice(1));
  const uv = withoutTail(hourly.uv_index.slice(1));
  if (
    temp === null ||
    feels === null ||
    humidity === null ||
    windSpeed === null ||
    windFrom === null ||
    code === undefined ||
    rain === null ||
    uv === null
  ) {
    return null;
  }
  const whole = Math.min(
    ...[temp, feels, humidity, windSpeed, windFrom, code, rain, uv].map(
      (list) => list.length,
    ),
  );
  if (whole < MIN_HOURS) return null;
  return {
    hours: hourly.time.slice(0, whole).map((at, i) => ({
      at,
      temp_c: temp[i]!,
      feels_c: feels[i]!,
      humidity: humidity[i]!,
      wind_kmh: windSpeed[i]!,
      wind_deg: windFrom[i]!,
      code: code[i]!,
      rain_chance: rain[i]!,
      uv: uv[i]!,
    })),
    days: daily.time.map((date, i) => ({
      date,
      sunrise: daily.sunrise[i]!,
      sunset: daily.sunset[i]!,
    })),
  };
}

/** Lets go of a body nobody will read. */
function discard(body: { cancel(): Promise<void> } | null): void {
  body?.cancel().catch(() => {});
}

/**
 * The body's text, or null over the cap. The cap holds on Content-Length and
 * on what is read, so a header that lies or is absent buys nothing.
 */
async function readCapped(response: Response): Promise<string | null> {
  if (Number(response.headers.get("content-length")) > MAX_WEATHER_BYTES) {
    discard(response.body);
    return null;
  }
  const reader = response.body?.getReader();
  if (reader === undefined) return "";
  const decoder = new TextDecoder();
  let text = "";
  let read = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    read += value.byteLength;
    if (read > MAX_WEATHER_BYTES) {
      discard(reader);
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

export class OpenMeteoProvider implements WeatherProvider {
  readonly source = "open-meteo";

  constructor(
    // Called as a plain function: a Worker refuses fetch with another `this`.
    private readonly fetchImpl: typeof fetch = (input, init) =>
      fetch(input, init),
  ) {}

  /** A network error rejects; the job counts it as a provider_error. */
  async fetchForecast(
    point: WeatherPoint,
    signal?: AbortSignal,
  ): Promise<WeatherResult> {
    const url = new URL(FORECAST_URL);
    url.search = new URLSearchParams({
      latitude: String(point.latitude),
      longitude: String(point.longitude),
      hourly: Object.keys(HOURLY_UNITS).join(","),
      daily: DAILY.join(","),
      timezone: TIME_ZONE,
      forecast_days: String(FORECAST_DAYS),
    }).toString();
    const { fetchImpl } = this;
    const response = await fetchImpl(url.href, {
      headers: { accept: "application/json" },
      // The request goes to Open-Meteo or nowhere.
      redirect: "manual",
      ...(signal === undefined ? {} : { signal }),
    });
    if (response.status !== 200) {
      discard(response.body);
      if (response.status === 429) return { ok: false, reason: "rate_limited" };
      // Only a server error can pass by itself. Any other status answers the
      // same request the same way, so it ends the run like a wrong shape.
      return {
        ok: false,
        reason: response.status >= 500 ? "provider_error" : "invalid_output",
      };
    }
    const text = await readCapped(response);
    if (text === null) return { ok: false, reason: "invalid_output" };
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      return { ok: false, reason: "invalid_output" };
    }
    const payload = toPayload(raw);
    return payload === null
      ? { ok: false, reason: "invalid_output" }
      : { ok: true, payload };
  }
}
