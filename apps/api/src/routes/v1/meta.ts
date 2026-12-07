import type { BuildInfo } from "@guia-la/contracts";

import { ApiHono } from "../../hono";
import { ok } from "../../envelope";
import { cache } from "../../middleware/cache";

export function metaRoutes(info: BuildInfo) {
  const r = new ApiHono();
  r.get("/build", cache("public-short"), (c) =>
    ok(c, info, { source: "build" }),
  );
  return r;
}
