// Media registration under /v1/admin (07-6b): metadata for a photo of a place,
// registered as a draft. No upload, presign or R2 exists until 07-7.
import { Hono } from "hono";

import type { ApiEnv } from "../../../app";
import { fail } from "../../../envelope";
import { requireRole } from "../../../middleware/auth";
import { cache } from "../../../middleware/cache";
import { jsonWrite } from "./shared";

export function adminMediaRoutes() {
  const r = new Hono<ApiEnv>();
  const route = cache("private-no-store");

  // RED STUB (07-6b): the guards are wired, the registration is not yet.
  r.post(
    "/destinations/:slug/places/:placeId/media",
    route,
    requireRole("editor"),
    jsonWrite,
    (c) => fail(c, 500, "internal_error"),
  );
  return r;
}
