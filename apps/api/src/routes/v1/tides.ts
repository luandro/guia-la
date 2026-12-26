import { OPERATIONS, tideDataSchema } from "@guia-la/contracts";
import type { TideData } from "@guia-la/contracts";
import { Hono } from "hono";

import type { ApiEnv } from "../../app";
import {
  endOfLocalDay,
  localParts,
  nextLocalDateChange,
  startOfLocalDay,
} from "../../boats";
import { instantOf } from "../../clock";
import { scopeOf } from "../../context";
import { fail, ok } from "../../envelope";
import { cache } from "../../middleware/cache";
import { parseQuery } from "../../query";
import { parseSeries, resolveTideDay } from "../../tides";
import type { FetchStatus, Series } from "../../tides";

/** A data_available: false answer is cached briefly so recovery shows fast. */
const UNAVAILABLE_MAX_AGE = 15;
/** The day is re-derived if local midnight passes while the answer is built. */
const MAX_ATTEMPTS = 3;
/**
 * Newest covering fetches considered. Ingest (07-9) writes one series per
 * fetch window, at most a few per day per station, so a handful of newest
 * covering rows is all a day can have; only the newest is ever served.
 */
const COVERING_LIMIT = 5;

export function tideRoutes() {
  const r = new Hono<ApiEnv>();
  r.get("/", cache("public-short"), async (c) => {
    const params = OPERATIONS.getTides.params.safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    const query = parseQuery(c, OPERATIONS.getTides.query);
    if (query === null || !query.ok) return fail(c, 400, "bad_request");
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");
    const zone = scope.destination.timeZone;
    const tides = scope.repo.tideObservations;
    const dateOf = (d: Date) => localParts(d, zone).date;

    // The reads are shaped by the local day, so the clock is read to pick it,
    // again AFTER the reads (the answer is for that instant), and once more
    // after the answer is built (the cache lifetime is measured from there).
    // If local midnight passed between any two reads, the work is redone.
    let t = instantOf(c);
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const day = dateOf(t);
      const dayStart = startOfLocalDay(t, zone).getTime();
      const dayEnd = endOfLocalDay(t, zone).getTime();
      const rows: { id: string; source: string }[] = [
        ...(await tides.coveringDay(
          dayStart,
          dayEnd,
          t.getTime(),
          COVERING_LIMIT,
        )),
      ];
      // Only the newest covering row is ever a candidate: an older fetch must
      // not answer when the newest one is malformed.
      const covering = rows.length > 0;
      const newest = covering ? rows[0] : undefined;
      if (!covering) {
        // Nothing covers: look at what is near the day, to say why. The
        // fetched-at cutoff is part of the query, so the limit bounds the
        // eligible rows and future-fetched rows cannot hide them.
        rows.push(
          ...(await tides.window(
            dayStart,
            dayEnd - 1,
            COVERING_LIMIT,
            t.getTime(),
          )),
        );
        const ended = await tides.endedBefore(dayStart, t.getTime());
        if (ended !== null) rows.push(ended);
      }
      // With a covering row only that row's own source status is loaded: the
      // older covering rows are never consulted, so a failed status of theirs
      // must not colour the answer (nor its last_good_fetch_at).
      const sources =
        newest === undefined
          ? [...new Set(rows.map((x) => x.source))]
          : [newest.source];
      const statuses: FetchStatus[] = [];
      for (const source of sources) {
        const s = await scope.repo.tideFetchStatus.bySource(source);
        if (s !== null) {
          statuses.push({
            source: s.source,
            status: s.status,
            lastSuccessAt: s.lastSuccessAt,
          });
        }
      }
      if (sources.length === 0) {
        for (const s of await scope.repo.tideFetchStatus.list()) {
          statuses.push({
            source: s.source,
            status: s.status,
            lastSuccessAt: s.lastSuccessAt,
          });
        }
      }
      const now = instantOf(c);
      if (dateOf(now) !== day) {
        t = now;
        continue;
      }

      const series: Series[] = [];
      const seen = new Set<string>();
      let malformed = 0;
      const malformedSources: string[] = [];
      // With a covering row, rows[0] is the newest and the only candidate:
      // a malformed one is series_invalid, never an older fetch. Without one,
      // every fallback row is a diagnostic, so all are parsed.
      const candidates = covering ? rows.slice(0, 1) : rows;
      for (const row of candidates) {
        if (seen.has(row.id)) continue;
        seen.add(row.id);
        const s = parseSeries(row);
        if (s === null) {
          malformed++;
          malformedSources.push(row.source);
          console.error("response row dropped", {
            category: "contract_violation",
            kind: "tide_series",
          });
        } else series.push(s);
      }

      const answer = resolveTideDay({
        at: now,
        zone,
        series,
        statuses,
        malformed,
        malformedSources,
        newestMalformed: newest !== undefined && malformed > 0,
      });
      let data: TideData;
      let validUntil = nextLocalDateChange(now, zone);
      if (answer.available) {
        validUntil = answer.validUntil;
        data = {
          data_available: true,
          timezone: zone,
          local_date: answer.localDate,
          source: answer.series.source,
          station_id: answer.series.stationId,
          series: {
            fetched_at: answer.series.fetchedAt.toISOString(),
            valid_from: answer.series.validFrom.toISOString(),
            valid_until: answer.series.validUntil.toISOString(),
          },
          ...(answer.table === null ? {} : { table: answer.table }),
          points: answer.points.map((p) => ({
            at: new Date(p.at).toISOString(),
            local_time: localParts(new Date(p.at), zone).time,
            height_m: p.heightM,
            ...(p.turn === undefined ? {} : { turn: p.turn }),
          })),
        };
      } else {
        data = {
          data_available: false,
          reason: answer.reason,
          timezone: zone,
          local_date: answer.localDate,
          last_good_fetch_at:
            answer.lastGoodFetchAt === null
              ? null
              : answer.lastGoodFetchAt.toISOString(),
        };
      }
      const checked = tideDataSchema.safeParse(data);
      if (!checked.success) {
        console.error("response dropped", {
          category: "contract_violation",
          kind: "tides",
        });
        return fail(c, 500, "internal_error");
      }

      const fin = instantOf(c);
      // The answer is redone if the local date moved or the answer's own
      // validity (day end, series end, staleness horizon) expired while it
      // was built: an expired series is never served as fresh.
      if (dateOf(fin) !== day || fin.getTime() > validUntil.getTime()) {
        t = fin;
        continue;
      }
      const remaining = Math.floor(
        (validUntil.getTime() - fin.getTime()) / 1000,
      );
      c.set(
        "maxAgeCap",
        answer.available ? remaining : Math.min(remaining, UNAVAILABLE_MAX_AGE),
      );
      return ok(c, checked.data, {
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
