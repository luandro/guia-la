import {
  tideDataSchema,
  tideParamsSchema,
  tideQuerySchema,
} from "@guia-la/contracts";
import { Hono } from "hono";

import type { ApiEnv } from "../../app";
import { instantOf } from "../../clock";
import { scopeOf } from "../../context";
import { fail, ok } from "../../envelope";
import { cache } from "../../middleware/cache";
import { parseQuery } from "../../query";

// RED STUB (07-4c): always answers "no_series".
export function tideRoutes() {
  const r = new Hono<ApiEnv>();
  r.get("/", cache("public-short"), async (c) => {
    const params = tideParamsSchema.safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    const query = parseQuery(c, tideQuerySchema);
    if (query === null || !query.ok) return fail(c, 400, "bad_request");
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");
    const now = instantOf(c);
    const data = tideDataSchema.parse({
      data_available: false,
      reason: "no_series",
      timezone: scope.destination.timeZone,
      local_date: now.toISOString().slice(0, 10),
      last_good_fetch_at: null,
    });
    return ok(c, data, {
      destination: scope.destination.slug,
      locale: scope.destination.defaultLocale,
      source: "d1",
      validUntil: now.toISOString(),
      generatedAt: now,
    });
  });
  return r;
}
