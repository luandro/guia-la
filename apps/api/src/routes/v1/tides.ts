import {
  tideDataSchema,
  tideParamsSchema,
  tideQuerySchema,
} from "@guia-la/contracts";
import type { TideData } from "@guia-la/contracts";
import { Hono } from "hono";

import type { ApiEnv } from "../../app";
import { endOfLocalDay, localParts, startOfLocalDay } from "../../boats";
import { instantOf } from "../../clock";
import { scopeOf } from "../../context";
import { fail, ok } from "../../envelope";
import { cache } from "../../middleware/cache";
import { parseQuery } from "../../query";
import { MAX_SERIES, parseSeries, resolveTideDay } from "../../tides";
import type { FetchStatus, Series } from "../../tides";

/** A data_available: false answer is cached briefly so recovery shows fast. */
const UNAVAILABLE_MAX_AGE = 15;
/** The local day is re-derived if the clock crosses midnight during the reads. */
const MAX_ATTEMPTS = 3;

export function tideRoutes() {
  const r = new Hono<ApiEnv>();
  r.get("/", cache("public-short"), async (c) => {
    const params = tideParamsSchema.safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    const query = parseQuery(c, tideQuerySchema);
    if (query === null || !query.ok) return fail(c, 400, "bad_request");
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");
    const zone = scope.destination.timeZone;
    const tides = scope.repo.tideObservations;

    // The reads are shaped by the local day, so the clock is read once to pick
    // it and again AFTER the reads: the answer, generated_at and the cache
    // lifetime describe the moment of the response. If midnight passed in
    // between, the reads are redone for the new day.
    let now = instantOf(c);
    let rows: unknown[] = [];
    let statuses: FetchStatus[] = [];
    let truncated = false;
    let settled = false;
    for (let attempt = 0; attempt < MAX_ATTEMPTS && !settled; attempt++) {
      const day = localParts(now, zone).date;
      const dayStart = startOfLocalDay(now, zone).getTime();
      const dayEnd = endOfLocalDay(now, zone).getTime();
      const window = await tides.window(dayStart, dayEnd - 1, MAX_SERIES + 1);
      const ended = await tides.endedBefore(dayStart);
      const status = await scope.repo.tideFetchStatus.list();
      truncated = window.length > MAX_SERIES;
      rows = ended === null ? window : [...window, ended];
      statuses = status.map((s) => ({
        source: s.source,
        status: s.status,
        lastSuccessAt: s.lastSuccessAt,
      }));
      const after = instantOf(c);
      settled = localParts(after, zone).date === day;
      now = after;
    }
    if (!settled) {
      console.error("clock unstable", { category: "clock_unstable" });
      return fail(c, 500, "internal_error");
    }

    const series: Series[] = [];
    for (const row of rows) {
      const s = parseSeries(row);
      if (s === null) {
        console.error("response row dropped", {
          category: "contract_violation",
          kind: "tide_series",
        });
      } else series.push(s);
    }

    const dayEnd = endOfLocalDay(now, zone);
    let data: TideData;
    let validUntil = dayEnd;
    let unavailable = true;
    if (truncated) {
      // More series than any real day can have: say so, never pick among a
      // partial read.
      console.error("response truncated", {
        category: "truncated",
        kind: "tide_series",
      });
      data = {
        data_available: false,
        reason: "series_invalid",
        timezone: zone,
        local_date: localParts(now, zone).date,
        last_good_fetch_at: null,
      };
    } else {
      const day = resolveTideDay({ at: now, zone, series, statuses });
      if (day.available) {
        unavailable = false;
        validUntil = day.validUntil;
        data = {
          data_available: true,
          timezone: zone,
          local_date: day.localDate,
          source: day.series.source,
          station_id: day.series.stationId,
          series: {
            fetched_at: day.series.fetchedAt.toISOString(),
            valid_from: day.series.validFrom.toISOString(),
            valid_until: day.series.validUntil.toISOString(),
          },
          points: day.points.map((p) => ({
            at: new Date(p.at).toISOString(),
            local_time: localParts(new Date(p.at), zone).time,
            height_m: p.heightM,
          })),
        };
      } else {
        data = {
          data_available: false,
          reason: day.reason,
          timezone: zone,
          local_date: day.localDate,
          last_good_fetch_at:
            day.lastGoodFetchAt === null
              ? null
              : day.lastGoodFetchAt.toISOString(),
        };
      }
    }
    const checked = tideDataSchema.safeParse(data);
    if (!checked.success) {
      console.error("response dropped", {
        category: "contract_violation",
        kind: "tides",
      });
      return fail(c, 500, "internal_error");
    }
    const remaining = Math.floor((validUntil.getTime() - now.getTime()) / 1000);
    c.set(
      "maxAgeCap",
      unavailable ? Math.min(remaining, UNAVAILABLE_MAX_AGE) : remaining,
    );
    return ok(c, checked.data, {
      destination: scope.destination.slug,
      locale: scope.destination.defaultLocale,
      source: "d1",
      validUntil: validUntil.toISOString(),
      generatedAt: now,
    });
  });
  return r;
}
