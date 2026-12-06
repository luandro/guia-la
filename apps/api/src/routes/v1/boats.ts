import {
  boatDataSchema,
  boatParamsSchema,
  boatQuerySchema,
} from "@guia-la/contracts";
import type { BoatData } from "@guia-la/contracts";
import { Hono } from "hono";

import type { ApiEnv } from "../../app";
import {
  endOfLocalDay,
  localParts,
  nextDepartures,
  parseSchedule,
} from "../../boats";
import type { Schedule } from "../../boats";
import { requestInstant } from "../../clock";
import { scopeOf } from "../../context";
import type { Scope } from "../../context";
import { fail, ok } from "../../envelope";
import { cache } from "../../middleware/cache";
import { parseQuery } from "../../query";

const MAX_PAGES = 10;
const PAGE = 100;
/** A data_available: false answer is cached briefly so recovery shows fast. */
const UNAVAILABLE_MAX_AGE = 15;

async function publishedSchedules(
  scope: Scope,
): Promise<{ rows: number; schedules: Schedule[] }> {
  const schedules: Schedule[] = [];
  let rows = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const batch = await scope.repo.boatSchedules.list({
      status: "published",
      limit: PAGE,
      offset: page * PAGE,
    });
    rows += batch.length;
    for (const row of batch) {
      const s = parseSchedule(row);
      if (s === null) {
        console.error("response row dropped", {
          category: "contract_violation",
          kind: "boat_schedule",
        });
      } else schedules.push(s);
    }
    if (batch.length < PAGE) break;
  }
  return { rows, schedules };
}

export function boatRoutes() {
  const r = new Hono<ApiEnv>();
  r.get("/next", cache("public-short"), async (c) => {
    const params = boatParamsSchema.safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    const query = parseQuery(c, boatQuerySchema);
    if (query === null || !query.ok) return fail(c, 400, "bad_request");
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");
    const zone = scope.destination.timeZone;
    const now = requestInstant(c, query.data.at);
    const { rows, schedules } = await publishedSchedules(scope);
    const result = nextDepartures(schedules, now, zone, query.data.limit ?? 5);

    let data: BoatData;
    let validUntil = endOfLocalDay(now, zone);
    let unavailable = false;
    if (rows > 0 && schedules.length === 0) {
      // Every stored schedule is malformed: say so, never an empty "all clear".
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
    const checked = boatDataSchema.safeParse(data);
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
    });
  });
  return r;
}
