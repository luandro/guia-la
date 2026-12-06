import { Hono } from "hono";
import type { BuildInfo } from "@guia-la/contracts";

import type { ApiEnv } from "../../app";
import { ok } from "../../envelope";
import { cache } from "../../middleware/cache";

export function metaRoutes(info: BuildInfo) {
  const r = new Hono<ApiEnv>();
  r.get("/build", cache("public-short"), (c) =>
    ok(c, info, { source: "build" }),
  );
  return r;
}
