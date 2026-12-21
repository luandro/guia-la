import {
  OPERATIONS,
  boatDataSchema,
  boatProvenanceDataSchema,
} from "@guia-la/contracts";
import type { BoatData, BoatProvenanceData } from "@guia-la/contracts";
import { Hono } from "hono";

import type { ApiEnv } from "../../app";
import { localParts, nextDepartures, nextLocalDateChange } from "../../boats";
import { instantOf } from "../../clock";
import { scopeOf } from "../../context";
import { fail, ok } from "../../envelope";
import { publishedSchedules } from "../../boat-reads";
import { cache } from "../../middleware/cache";
import { parseQuery } from "../../query";
import { scheduleRoutes } from "./boat-schedules";

/** A data_available: false answer is cached briefly so recovery shows fast. */
const UNAVAILABLE_MAX_AGE = 15;

export function boatRoutes() {
  const r = new Hono<ApiEnv>();
  // 08-3a: the schedule list (and route detail) live in their own file.
  scheduleRoutes(r);
  r.get("/next", cache("public-short"), async (c) => {
    const params = OPERATIONS.getNextBoats.params.safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    const query = parseQuery(c, OPERATIONS.getNextBoats.query);
    if (query === null || !query.ok) return fail(c, 400, "bad_request");
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");
    const zone = scope.destination.timeZone;
    const withProvenance = query.data.provenance === "1";
    const read = await publishedSchedules(scope);
    const { rows, provenance, truncated } = read;
    let schedules = read.schedules;
    if (withProvenance) {
      // A departure is never sent without its provenance: schedules whose
      // stored provenance fails the contract are left out (and logged).
      schedules = schedules.filter((s) => {
        if (provenance.has(s.id)) return true;
        console.error("response row dropped", {
          category: "contract_violation",
          kind: "boat_schedule_provenance",
        });
        return false;
      });
    }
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
