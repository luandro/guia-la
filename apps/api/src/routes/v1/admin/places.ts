// Editor place routes under /v1/admin (07-6a): the drafts of the path's
// destination, and the writes on a place. The token check is the one of the
// /v1/admin app these are mounted in; every route here also needs a role for
// that destination.
import type { Context } from "hono";
import { Hono } from "hono";

import type { ApiEnv } from "../../../app";
import { fail } from "../../../envelope";
import { requireRole } from "../../../middleware/auth";
import { cache } from "../../../middleware/cache";

// RED (07-6a): fail-closed stubs. The four routes are mounted where they will
// live, behind the role check, and answer 404 until they are built;
// test/admin/*.test.ts is their specification.

export function adminPlaceRoutes() {
  const r = new Hono<ApiEnv>();
  const route = cache("private-no-store");
  const notBuilt = (c: Context<ApiEnv>) => fail(c, 404, "not_found");

  r.get("/destinations/:slug/places", route, requireRole("editor"), notBuilt);
  r.post("/destinations/:slug/places", route, requireRole("editor"), notBuilt);
  r.get(
    "/destinations/:slug/places/:placeId",
    route,
    requireRole("editor"),
    notBuilt,
  );
  r.patch(
    "/destinations/:slug/places/:placeId",
    route,
    requireRole("editor"),
    notBuilt,
  );
  return r;
}
