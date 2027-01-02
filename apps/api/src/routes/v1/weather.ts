import { OPERATIONS } from "@guia-la/contracts";
import { Hono } from "hono";

import type { ApiEnv } from "../../app";
import { instantOf } from "../../clock";
import { scopeOf } from "../../context";
import { fail, ok } from "../../envelope";
import { cache } from "../../middleware/cache";
import { parseQuery } from "../../query";
import { nextFullHour, resolveWeather } from "../../weather";

/** A data_available: false answer is cached briefly so recovery shows fast. */
const UNAVAILABLE_MAX_AGE = 15;
/** The answer is redone if its hour or its forecast ends while it is built. */
const MAX_ATTEMPTS = 3;

export function weatherRoutes() {
  const r = new Hono<ApiEnv>();
  r.get("/", cache("public-short"), async (c) => {
    const params = OPERATIONS.getWeather.params.safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    const query = parseQuery(c, OPERATIONS.getWeather.query);
    if (query === null || !query.ok) return fail(c, 400, "bad_request");
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");

    // As for the tides: the clock is read before the forecast is, again AFTER
    // (the answer is for that instant), and once more when the answer is built
    // (the cache lifetime is measured from there). If the hour turned or the
    // forecast expired in between, the work is redone with a new read: the
    // hourly fetch may have replaced the row.
    let t = instantOf(c);
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const hourEnd = nextFullHour(t);
      const row = await scope.repo.weather.get();
      const now = instantOf(c);
      if (now >= hourEnd) {
        t = now;
        continue;
      }
      const { data, validUntil } = resolveWeather({
        at: now,
        zone: scope.destination.timeZone,
        row,
      });
      if (!data.data_available && data.reason === "invalid") {
        console.error("response row dropped", {
          category: "contract_violation",
          kind: "weather_forecast",
        });
      }
      // No check of the answer against weatherDataSchema here, unlike in the
      // other routes: it is built from a payload that was just checked value
      // by value, and the schema's first use costs more than the free plan
      // allows a request. weather-cpu.test.ts holds the answers to it.
      const fin = instantOf(c);
      // An answer holds AT its forecast's last instant, but not at the next
      // full hour, which has another current hour.
      if (fin >= hourEnd || fin > validUntil) {
        t = fin;
        continue;
      }
      const remaining = Math.floor(
        (validUntil.getTime() - fin.getTime()) / 1000,
      );
      c.set(
        "maxAgeCap",
        data.data_available
          ? remaining
          : Math.min(remaining, UNAVAILABLE_MAX_AGE),
      );
      return ok(c, data, {
        destination: scope.destination.slug,
        locale: scope.destination.defaultLocale,
        source: "d1",
        validUntil: validUntil.toISOString(),
        generatedAt: now,
      });
    }
    console.error("clock unstable", { category: "clock_unstable" });
    return fail(c, 500, "internal_error");
  });
  return r;
}
