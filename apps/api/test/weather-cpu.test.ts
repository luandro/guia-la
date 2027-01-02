// The weather within the free plan's 10 ms (issue #305): neither the hourly job
// nor the request runs a schema over the forecast, and the plain checks that
// do the work judge every answer as the schemas do.
import { weatherDataSchema } from "@guia-la/contracts";
import { weatherPayloadSchema } from "@guia-la/db";
import { seedDestination } from "@guia-la/db/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createApp } from "../src/app";
import { OpenMeteoProvider, readAnswer } from "../src/ingest/open-meteo";
import { WEATHER_TARGETS, runWeatherIngest } from "../src/ingest/weather-job";
import { resolveWeather } from "../src/weather";
import recorded from "./fixtures/open-meteo-forecast.json" with { type: "json" };
import { testBindings } from "./helpers.test-helper";
import { answerSchema } from "./open-meteo-answer.test-helper";
import { HOUR_MS, forecast, local } from "./weather.test-helper";

const AT = new Date("2026-12-28T20:05:00Z");

afterEach(() => vi.restoreAllMocks());

describe("the forecast passes no schema", () => {
  it("in the hourly job or in the request", async () => {
    const { stand, repo } = await testBindings();
    await seedDestination(stand, {
      id: "d-cotijuba",
      slug: "cotijuba",
      name: "Cotijuba",
      defaultLocale: "pt-BR",
      locales: ["pt-BR"],
      timeZone: "America/Belem",
    });
    const schemas = [
      vi.spyOn(weatherPayloadSchema, "safeParse"),
      vi.spyOn(weatherDataSchema, "safeParse"),
    ];
    const [outcome] = await runWeatherIngest(
      repo,
      WEATHER_TARGETS,
      {
        "open-meteo": new OpenMeteoProvider(async () =>
          Response.json(recorded.answer),
        ),
      },
      {
        now: () => AT,
        sleep: async () => {},
        timeout: () => new Promise(() => {}),
      },
    );
    expect(outcome).toMatchObject({ kind: "stored" });
    const res = await createApp({ repo, now: () => AT }).request(
      "/v1/destinations/cotijuba/weather",
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ data: { data_available: true } });
    for (const schema of schemas) expect(schema).not.toHaveBeenCalled();
  });
});

describe("readAnswer", () => {
  type Any = Record<string, Record<string, unknown>>;
  /** Both verdicts, and the same values when the answer is taken. */
  function agree(value: unknown, why: string): boolean {
    const bySchema = answerSchema.safeParse(value);
    const read = readAnswer(value);
    expect(read !== null, why).toBe(bySchema.success);
    if (bySchema.success) {
      const { hourly, daily } = bySchema.data;
      expect(read, why).toEqual({ hourly, daily });
    }
    return bySchema.success;
  }
  const edited = (edit: (a: Any) => void): Any => {
    const copy = structuredClone(recorded.answer) as unknown as Any;
    edit(copy);
    return copy;
  };
  const JUNK: unknown[] = [
    undefined,
    null,
    true,
    0,
    -0,
    1.5,
    -10_800,
    "-10800",
    Number.NaN,
    Number.POSITIVE_INFINITY,
    "",
    "iso8601",
    "unixtime",
    "°C",
    "°F",
    "America/Belem",
    "GMT",
    "2026-12-28",
    "2026-02-30",
    "2026-12-28T16:00",
    "2026-12-28T16:00:00",
    "2026-02-30T16:00",
    "2026-12-28 16:00",
    "2026-12-28T24:00",
    "+010000-01-01",
    "+010000-01-01T06:00",
    [],
    [1],
    {},
  ];

  it("takes the recorded answer", () => {
    expect(agree(recorded.answer, "the recorded answer")).toBe(true);
  });

  it("refuses a day of the year 10000, with its sun in place", () => {
    const far = edited((a) => {
      (a.daily!.time as string[]).unshift("+010000-01-01");
      (a.daily!.sunrise as string[]).unshift("2026-12-27T06:08");
      (a.daily!.sunset as string[]).unshift("2026-12-27T18:20");
    });
    expect(agree(far, "a day of the year 10000")).toBe(false);
  });

  it("agrees with the schema on junk at every level", () => {
    const taken = { yes: 0, no: 0 };
    const check = (value: unknown, why: string) =>
      agree(value, why) ? taken.yes++ : taken.no++;
    for (const junk of JUNK) check(junk, String(junk));
    for (const key of Object.keys(recorded.answer)) {
      for (const junk of JUNK) {
        check(
          edited((a) => void ((a as Record<string, unknown>)[key] = junk)),
          `${key} = ${String(junk)}`,
        );
      }
      check(
        edited((a) => void delete a[key]),
        `no ${key}`,
      );
    }
    for (const group of ["hourly_units", "hourly", "daily_units", "daily"]) {
      const fields = Object.keys(
        (recorded.answer as unknown as Any)[group] as object,
      );
      for (const field of fields) {
        check(
          edited((a) => void delete a[group]![field]),
          `no ${group}.${field}`,
        );
        for (const junk of JUNK) {
          check(
            edited((a) => void (a[group]![field] = junk)),
            `${group}.${field} = ${String(junk)}`,
          );
          if (group.endsWith("_units")) continue;
          for (const at of [0, 3]) {
            check(
              edited((a) => void ((a[group]![field] as unknown[])[at] = junk)),
              `${group}.${field}[${at}] = ${String(junk)}`,
            );
          }
        }
        if (group.endsWith("_units")) continue;
        check(
          edited((a) => void (a[group]![field] as unknown[]).pop()),
          `${group}.${field} one short`,
        );
        check(
          edited((a) => void (a[group]![field] as unknown[]).reverse()),
          `${group}.${field} reversed`,
        );
      }
    }
    expect(taken.yes).toBeGreaterThan(20);
    expect(taken.no).toBeGreaterThan(500);
    // About 1 s of work, and several on a busy computer.
  }, 30_000);
});

describe("the answer keeps the contract without a check at run time", () => {
  const zones = ["America/Belem", "Asia/Kolkata", "America/New_York", "UTC"];

  it("all through a forecast's life, every fifth hour, in zones with other offsets", () => {
    let available = 0;
    for (const zone of zones) {
      for (const hours of [1, 30, 167]) {
        const payload = forecast("2026-12-06", () => ({}), hours);
        for (let h = -1; h <= hours; h += 5) {
          const at = new Date(
            local("2026-12-06T00:20").getTime() + h * HOUR_MS,
          );
          for (const age of [0, 3 * HOUR_MS, 3 * HOUR_MS + 1]) {
            const { data } = resolveWeather({
              at,
              zone,
              row: {
                source: "open-meteo",
                fetchedAt: new Date(at.getTime() - age),
                payload,
                status: "ok",
              },
            });
            const checked = weatherDataSchema.safeParse(data);
            expect(checked.success, `${zone} ${hours} ${h} ${age}`).toBe(true);
            expect(checked.data).toEqual(data);
            if (data.data_available) available++;
          }
        }
      }
    }
    expect(available).toBeGreaterThan(100);
  });

  it("with the lowest and the highest value of every field", () => {
    const edges = [
      { temp_c: -90, feels_c: -90, humidity: 0, wind_kmh: 0, wind_deg: 0 },
      { temp_c: 90, feels_c: 90, humidity: 100, wind_kmh: 500, wind_deg: 360 },
      { code: 0, rain_chance: 0, uv: 0 },
      { code: 99, rain_chance: 100, uv: 50 },
    ];
    for (const edge of edges) {
      const at = local("2026-12-06T09:20");
      const { data } = resolveWeather({
        at,
        zone: "America/Belem",
        row: {
          source: "open-meteo",
          fetchedAt: at,
          payload: forecast("2026-12-06", () => edge),
          status: "ok",
        },
      });
      expect(data.data_available).toBe(true);
      expect(weatherDataSchema.safeParse(data).success).toBe(true);
    }
  });
});
