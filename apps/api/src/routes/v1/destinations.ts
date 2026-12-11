import {
  destinationDataSchema,
  destinationParamsSchema,
  destinationQuerySchema,
} from "@guia-la/contracts";
import { Hono } from "hono";

import type { ApiEnv } from "../../app";
import { scopeOf } from "../../context";
import { fail, ok } from "../../envelope";
import { cache } from "../../middleware/cache";
import { parseQuery } from "../../query";

export function destinationRoutes() {
  const r = new Hono<ApiEnv>();
  r.get("/:slug", cache("public-short"), async (c) => {
    const params = destinationParamsSchema.safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    const query = parseQuery(c, destinationQuerySchema);
    if (query === null || !query.ok) return fail(c, 400, "bad_request");
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");
    const d = scope.destination;
    const data = destinationDataSchema.safeParse({
      slug: d.slug,
      name: d.name,
      default_locale: d.defaultLocale,
      locales: d.locales,
      timezone: d.timeZone,
      flags: d.flags,
    });
    if (!data.success) {
      console.error("response row dropped", {
        category: "contract_violation",
        kind: "destination",
      });
      return fail(c, 404, "not_found");
    }
    return ok(c, data.data, {
      destination: d.slug,
      locale: d.defaultLocale,
      source: "d1",
    });
  });
  return r;
}
