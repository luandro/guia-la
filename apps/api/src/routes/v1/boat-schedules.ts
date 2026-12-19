// GET /v1/destinations/:slug/boats/schedules (08-3a): every route with its
// current and upcoming published schedules and their record provenance. The
// local date comes only from the server clock and the destination's zone.
import { OPERATIONS, boatScheduleListDataSchema } from "@guia-la/contracts";
import type { BoatScheduleListData } from "@guia-la/contracts";
import type { Hono } from "hono";

import type { ApiEnv } from "../../app";
import { publishedSchedules } from "../../boat-reads";
import { scheduleList } from "../../boat-schedules";
import { localParts, nextLocalDateChange } from "../../boats";
import { instantOf } from "../../clock";
import { scopeOf } from "../../context";
import { fail, ok } from "../../envelope";
import { cache } from "../../middleware/cache";
import { parseQuery } from "../../query";

/** A data_available: false answer is cached briefly so recovery shows fast. */
const UNAVAILABLE_MAX_AGE = 15;

export function scheduleRoutes(r: Hono<ApiEnv>) {
  r.get("/schedules", cache("public-short"), async (c) => {
    const params = OPERATIONS.listBoatSchedules.params.safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    const query = parseQuery(c, OPERATIONS.listBoatSchedules.query);
    if (query === null || !query.ok) return fail(c, 400, "bad_request");
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");
    const zone = scope.destination.timeZone;
    const { rows, schedules, provenance, truncated } =
      await publishedSchedules(scope);
    // The clock is read after the reads, as in /boats/next.
    const now = instantOf(c);
    const today = localParts(now, zone).date;

    let data: BoatScheduleListData;
    if (truncated || (rows > 0 && schedules.length === 0)) {
      // Too many rows to read, or every stored schedule malformed.
      data = {
        data_available: false,
        reason: "schedule_invalid",
        timezone: zone,
        local_date: today,
        valid_until: null,
      };
    } else {
      const result = await scheduleList(schedules, provenance, today);
      data = { ...result, timezone: zone };
    }
    const checked = boatScheduleListDataSchema.safeParse(data);
    if (!checked.success) {
      console.error("response dropped", {
        category: "contract_violation",
        kind: "boat_schedules",
      });
      return fail(c, 500, "internal_error");
    }
    // Validity and the listed exceptions turn on the local date.
    const validUntil = nextLocalDateChange(now, zone);
    const remaining = Math.floor((validUntil.getTime() - now.getTime()) / 1000);
    c.set(
      "maxAgeCap",
      checked.data.data_available
        ? remaining
        : Math.min(remaining, UNAVAILABLE_MAX_AGE),
    );
    return ok(c, checked.data, {
      destination: scope.destination.slug,
      locale: scope.destination.defaultLocale,
      source: "d1",
      validUntil: validUntil.toISOString(),
      generatedAt: now,
    });
  });
}
