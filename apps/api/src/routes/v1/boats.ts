import {
  OPERATIONS,
  boatDataSchema,
  boatProvenanceDataSchema,
} from "@guia-la/contracts";
import type { BoatData, BoatProvenanceData } from "@guia-la/contracts";
import { Hono } from "hono";

import type { ApiEnv } from "../../app";
import {
  localParts,
  nextDepartures,
  nextLocalDateChange,
  parseSchedule,
} from "../../boats";
import type { Schedule } from "../../boats";
import { instantOf } from "../../clock";
import { scopeOf } from "../../context";
import type { Scope } from "../../context";
import { fail, ok } from "../../envelope";
import { cache } from "../../middleware/cache";
import { parseQuery } from "../../query";

/**
 * Hard cap: MAX_PAGES pages of PAGE rows (1000 schedules) per destination.
 * Past the cap the answer is data_available: false (schedule_invalid), never
 * a list built from the first 1000 rows.
 */
const MAX_PAGES = 10;
const PAGE = 100;
/** A data_available: false answer is cached briefly so recovery shows fast. */
const UNAVAILABLE_MAX_AGE = 15;

/** The record provenance of one published schedule, as the wire spells it. */
interface Provenance {
  source: string;
  source_url: string;
  checked_at: string;
  license: string;
}

/**
 * The provenance columns of a stored row, or null when any is missing or not
 * of its column's type: a departure is never sent with partial provenance.
 */
function provenanceOf(row: unknown): Provenance | null {
  if (typeof row !== "object" || row === null) return null;
  const r = row as Record<string, unknown>;
  const { source, sourceUrl, checkedAt, license } = r;
  if (
    typeof source !== "string" ||
    typeof sourceUrl !== "string" ||
    typeof license !== "string" ||
    !(checkedAt instanceof Date) ||
    Number.isNaN(checkedAt.getTime())
  ) {
    return null;
  }
  return {
    source,
    source_url: sourceUrl,
    checked_at: checkedAt.toISOString(),
    license,
  };
}

async function publishedSchedules(scope: Scope): Promise<{
  rows: number;
  schedules: Schedule[];
  provenance: Map<string, Provenance>;
  truncated: boolean;
}> {
  const schedules: Schedule[] = [];
  const provenance = new Map<string, Provenance>();
  let rows = 0;
  // One page past the cap is read only to learn whether rows remain.
  for (let page = 0; page <= MAX_PAGES; page++) {
    const batch = await scope.repo.boatSchedules.list({
      status: "published",
      limit: PAGE,
      offset: page * PAGE,
    });
    if (page === MAX_PAGES) {
      if (batch.length === 0) break;
      console.error("response truncated", {
        category: "truncated",
        kind: "boat_schedule",
      });
      return { rows, schedules, provenance, truncated: true };
    }
    rows += batch.length;
    for (const row of batch) {
      const s = parseSchedule(row);
      const p = provenanceOf(row);
      if (p !== null && s !== null) provenance.set(s.id, p);
      if (s === null) {
        console.error("response row dropped", {
          category: "contract_violation",
          kind: "boat_schedule",
        });
      } else schedules.push(s);
    }
    if (batch.length < PAGE) break;
  }
  return { rows, schedules, provenance, truncated: false };
}

export function boatRoutes() {
  const r = new Hono<ApiEnv>();
  r.get("/next", cache("public-short"), async (c) => {
    const params = OPERATIONS.getNextBoats.params.safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    const query = parseQuery(c, OPERATIONS.getNextBoats.query);
    if (query === null || !query.ok) return fail(c, 400, "bad_request");
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");
    const zone = scope.destination.timeZone;
    const withProvenance = query.data.provenance === "1";
    const { rows, schedules, provenance, truncated } =
      await publishedSchedules(scope);
    // The clock is read after the reads: the answer and its freshness both
    // describe the moment of the response, not the start of the request.
    const now = instantOf(c);
    // Over the row cap the answer is schedule_invalid: compute nothing.
    const result = truncated
      ? null
      : nextDepartures(schedules, now, zone, query.data.limit ?? 5);

    let data: BoatData;
    // The answer must not outlive the first instant the local date can differ:
    // a DST fall-back at local midnight repeats an hour of the same date while
    // endOfLocalDay is the next midnight, which can be much later.
    let validUntil = nextLocalDateChange(now, zone);
    let unavailable = false;
    if (result === null || (rows > 0 && schedules.length === 0)) {
      // Too many rows to read, or every stored schedule malformed: say so,
      // never an empty "all clear" or a list from part of the rows.
      unavailable = true;
      data = {
        data_available: false,
        reason: "schedule_invalid",
        timezone: zone,
        local_date: localParts(now, zone).date,
        departures: [],
        valid_until: null,
      };
    } else if (!result.available) {
      unavailable = true;
      data = {
        data_available: false,
        reason: result.reason,
        timezone: zone,
        local_date: result.localDate,
        departures: [],
        valid_until: result.validUntil,
      };
    } else {
      const first = result.departures[0];
      if (first !== undefined && first.departsAt < validUntil) {
        validUntil = first.departsAt; // the list changes when it leaves
      }
      data = {
        data_available: true,
        timezone: zone,
        local_date: result.localDate,
        departures: result.departures.map((d) => ({
          schedule_id: d.scheduleId,
          route_from: d.routeFrom,
          route_to: d.routeTo,
          operator: d.operator,
          departs_at: d.departsAt.toISOString(),
          local_date: d.localDate,
          local_time: d.localTime,
          day: d.day,
        })),
        next_service_date: result.nextServiceDate,
      };
    }
    let body: BoatData | BoatProvenanceData = data;
    if (withProvenance && data.data_available) {
      // Every departure comes from a schedule read above; one without its
      // provenance is a contract violation, never a departure without it.
      body = {
        ...data,
        departures: data.departures.map((d) => ({
          ...d,
          ...(provenance.get(d.schedule_id) ?? {}),
        })),
      } as BoatProvenanceData;
    }
    const checked = (
      withProvenance ? boatProvenanceDataSchema : boatDataSchema
    ).safeParse(body);
    if (!checked.success) {
      console.error("response dropped", {
        category: "contract_violation",
        kind: "boats",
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
