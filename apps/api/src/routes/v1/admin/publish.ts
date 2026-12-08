// Publish state writes under /v1/admin (07-6b): a place goes live or comes
// back to draft. The transition is one audited batch with a version guard; an
// editor may change the state of their own place, an admin any place.
import { Hono } from "hono";

import type { ApiEnv } from "../../../app";
import { fail } from "../../../envelope";
import { requireRole } from "../../../middleware/auth";
import { cache } from "../../../middleware/cache";
import { jsonWrite } from "./shared";

export function adminPublishRoutes() {
  const r = new Hono<ApiEnv>();
  const route = cache("private-no-store");

  // RED STUB (07-6b): the guards are wired, the transition is not yet.
  r.post(
    "/destinations/:slug/places/:placeId/publish",
    route,
    requireRole("editor"),
    jsonWrite,
    (c) => fail(c, 500, "internal_error"),
  );
  r.post(
    "/destinations/:slug/places/:placeId/unpublish",
    route,
    requireRole("editor"),
    jsonWrite,
    (c) => fail(c, 500, "internal_error"),
  );
  return r;
}
