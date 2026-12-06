import {
  destinationParamsSchema,
  destinationQuerySchema,
} from "@guia-la/contracts";
import type { DestinationData } from "@guia-la/contracts";
import { Hono } from "hono";

import type { ApiEnv } from "../../app";
import { scopeOf } from "../../context";
import { fail, ok } from "../../envelope";
import { cache } from "../../middleware/cache";
import { queryObject } from "../../query";

export function destinationRoutes() {
  const r = new Hono<ApiEnv>();
  r.get("/:slug", cache("public-short"), async (c) => {
    const params = destinationParamsSchema.safeParse(c.req.param());
    if (!params.success) return fail(c, 400, "bad_request");
    if (!destinationQuerySchema.safeParse(queryObject(c)).success) {
      return fail(c, 400, "bad_request");
    }
    const scope = await scopeOf(c, params.data.slug);
    if (scope === null) return fail(c, 404, "not_found");
    const d = scope.destination;
    const data: DestinationData = {
      slug: d.slug,
      name: d.name,
      defaultLocale: d.defaultLocale,
      locales: d.locales,
      timeZone: d.timeZone,
      flags: d.flags,
    };
    return ok(c, data, {
      destination: d.slug,
      locale: d.defaultLocale,
      source: "d1",
    });
  });
  return r;
}
