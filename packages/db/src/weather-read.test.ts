// readWeatherPayload is the fast form of weatherPayloadSchema (issue #305): the
// free plan counts the milliseconds. The schema stays the definition, and this
// test holds the two to the same verdict on every broken forecast it can make.
import { describe, expect, it } from "vitest";

import { readWeatherPayload, weatherPayloadSchema } from "./validators";
import type { WeatherPayload } from "./validators";

const H = 3_600_000;
const T0 = Date.UTC(2026, 11, 6, 3);

const payload = (hours = 3, days = 2): WeatherPayload => ({
  hours: Array.from({ length: hours }, (_, i) => ({
    at: T0 + i * H,
    temp_c: 31.2,
    feels_c: 36.4,
    humidity: 74,
    wind_kmh: 14.5,
    wind_deg: 90,
    code: 2,
    rain_chance: 10,
    uv: 5.5,
  })),
  days: Array.from({ length: days }, (_, n) => ({
    date: new Date(Date.UTC(2026, 11, 6 + n)).toISOString().slice(0, 10),
    sunrise: Date.UTC(2026, 11, 6 + n, 8, 58),
    sunset: Date.UTC(2026, 11, 6 + n, 21, 15),
  })),
});

/** Both verdicts, and the same forecast when it is taken. */
function agree(value: unknown, why: string): boolean {
  const bySchema = weatherPayloadSchema.safeParse(value);
  const read = readWeatherPayload(value);
  expect(read !== null, why).toBe(bySchema.success);
  if (bySchema.success) expect(read, why).toEqual(bySchema.data);
  return bySchema.success;
}

const BOUNDS = [-90, 0, 1, 50, 90, 99, 100, 360, 500, 8.64e15, T0, T0 + H];
const VALUES: unknown[] = [
  undefined,
  null,
  true,
  "",
  "31.2",
  "2026-12-06",
  [],
  {},
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY,
  -0,
  0.5,
  1e20,
  2 ** 53,
  ...BOUNDS.flatMap((n) => [n, n - 1, n + 1, n + 0.25, n - 0.25]),
  Date.UTC(2026, 11, 6, 8, 58) / 1000,
];
const DATES: unknown[] = [
  "2026-02-30",
  "2024-02-29",
  "2026-02-29",
  "2026-12-6",
  "2026-12-06 ",
  "2026-12-06T00:00",
  "+002026-12-06",
  "+010000-01-01",
  "-000001-12-31",
  "0000-12-06",
  "2026-13-01",
  "2026-00-10",
  "20261206",
];

describe("readWeatherPayload", () => {
  it("takes what the schema takes: one hour, a week, the most it may hold", () => {
    for (const [hours, days] of [
      [1, 1],
      [167, 7],
      [192, 8],
    ] as const) {
      expect(agree(payload(hours, days), `${hours} hours`)).toBe(true);
    }
  });

  it("agrees with the schema on every value in every field", () => {
    const taken = { yes: 0, no: 0 };
    const check = (value: unknown, why: string) =>
      agree(value, why) ? taken.yes++ : taken.no++;
    for (const list of ["hours", "days"] as const) {
      for (const field of Object.keys(payload()[list][0]!)) {
        for (const value of [...VALUES, ...DATES]) {
          for (const at of [0, 1]) {
            const changed = structuredClone(payload()) as unknown as Record<
              string,
              Record<string, unknown>[]
            >;
            changed[list]![at]![field] = value;
            check(changed, `${list}[${at}].${field} = ${String(value)}`);
          }
        }
        const without = structuredClone(payload()) as unknown as Record<
          string,
          Record<string, unknown>[]
        >;
        delete without[list]![0]![field];
        check(without, `${list}[0] without ${field}`);
      }
    }
    // Neither verdict may be the only one, or the test would prove nothing.
    expect(taken.yes).toBeGreaterThan(100);
    expect(taken.no).toBeGreaterThan(500);
  });

  it("agrees on the sun around a day's limits", () => {
    const midnight = Date.UTC(2026, 11, 6);
    for (const sunrise of [-37, -36, -1, 0, 9, 35, 36, 37]) {
      for (const sunset of [-36, 0, 9, 21, 36, 37]) {
        for (const ms of [-1, 0, 1]) {
          const changed = payload(1, 1);
          changed.days[0]!.sunrise = midnight + sunrise * H;
          changed.days[0]!.sunset = midnight + sunset * H + ms;
          agree(changed, `${sunrise} h to ${sunset} h and ${ms} ms`);
        }
      }
    }
  });

  it("gives back a copy that holds the checked values and nothing else", () => {
    const given = payload();
    // JSON.stringify would ask this, and store 90 for a checked 31.2.
    Object.defineProperty(given.hours[0], "toJSON", {
      value: () => ({ ...payload().hours[0], temp_c: 90 }),
    });
    const read = readWeatherPayload(given);
    expect(JSON.parse(JSON.stringify(read))).toEqual(payload());
    given.hours[1]!.temp_c = -50;
    given.days[0]!.sunset = 0;
    expect(read).toEqual(payload());
  });

  it("counts only a field that is the hour's or the day's own", () => {
    for (const [list, field] of [
      ["hours", "temp_c"],
      ["days", "sunset"],
    ] as const) {
      const given = payload(1, 1) as unknown as Record<
        string,
        Record<string, unknown>[]
      >;
      const { [field]: value, ...rest } = given[list]![0]!;
      const inherited = Object.create(
        Object.defineProperty({}, field, { value }),
      ) as Record<string, unknown>;
      given[list] = [Object.assign(inherited, rest, { extra: 1 })];
      expect(agree(given, `${list}: an inherited ${field}`)).toBe(false);
    }
  });

  it("sees an extra field when one of the hour's own is hidden", () => {
    const given = payload(1, 1);
    Object.defineProperty(given.hours[0], "temp_c", { enumerable: false });
    Object.assign(given.hours[0]!, { extra: 1 });
    expect(agree(given, "a hidden temp_c")).toBe(false);
  });

  it("reads every slot of a list, whatever the list says of itself", () => {
    for (const list of ["hours", "days"] as const) {
      const given = payload(1, 1) as unknown as Record<string, unknown[]>;
      given[list] = [{ wrong: true }];
      Object.defineProperty(given[list], Symbol.iterator, {
        value: function* () {},
      });
      expect(agree(given, `${list}: a list that yields nothing`)).toBe(false);
    }
  });

  it("refuses a year of five digits, with its sun in place", () => {
    const far = payload(1, 1);
    const midnight = Date.parse("+010000-01-01T00:00:00.000Z");
    far.days = [
      {
        date: "+010000-01-01",
        sunrise: midnight + 9 * H,
        sunset: midnight + 21 * H,
      },
      ...far.days,
    ];
    expect(agree(far, "+010000-01-01")).toBe(false);
  });

  it("agrees on everything that isn't the shape", () => {
    const good = payload();
    const bad: [string, unknown][] = [
      ...VALUES.map((v): [string, unknown] => [String(v), v]),
      ["a list", [good]],
      ["no days", { hours: good.hours }],
      ["no hours", { days: good.days }],
      ["one field more", { ...good, source: "x" }],
      ["one field more, undefined", { ...good, source: undefined }],
      ["an empty hour list", { ...good, hours: [] }],
      ["an empty day list", { ...good, days: [] }],
      ["193 hours", { ...good, hours: payload(193).hours }],
      ["9 days", { ...good, days: payload(1, 9).days }],
      ["hours as an object", { ...good, hours: { ...good.hours } }],
      ["a null hour", { ...good, hours: [null] }],
      ["a null day", { ...good, days: [null] }],
      ["a list as an hour", { ...good, hours: [[]] }],
      ["hours backwards", { ...good, hours: [...good.hours].reverse() }],
      ["days backwards", { ...good, days: [...good.days].reverse() }],
      ["an hour twice", { ...good, hours: [good.hours[0], good.hours[0]] }],
      ["a day twice", { ...good, days: [good.days[0], good.days[0]] }],
      ["an hour's extra", { ...good, hours: [{ ...good.hours[0], x: 1 }] }],
      ["a day's extra", { ...good, days: [{ ...good.days[0], x: 1 }] }],
    ];
    for (const [why, value] of bad) expect(agree(value, why), why).toBe(false);
  });
});
