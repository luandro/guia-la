import { Hono } from "hono";

import type { ApiEnv } from "../../../app";
import { principalOf } from "../../../context";
import { ok } from "../../../envelope";
import { accessAuth, requireRole } from "../../../middleware/auth";
import type { AuthOptions } from "../../../middleware/auth";
import { cache } from "../../../middleware/cache";

/**
 * /v1/admin. Every route here is behind the Access token and a role for the
 * destination in its path.
 */
export function adminRoutes(opts: AuthOptions | undefined) {
  const r = new Hono<ApiEnv>();
  // First, so an unknown /v1/admin path is a 401 for a caller without a
  // valid token, never a 404 that says which admin paths exist.
  r.use("*", accessAuth(opts));
  r.get(
    "/destinations/:slug/whoami",
    cache("private-no-store"),
    requireRole("editor"),
    (c) => {
      // RED (07-5): placeholder; the real handler reads the OPERATIONS entry.
      const principal = principalOf(c);
      return ok(
        c,
        {
          email: principal.email,
          role: principal.role,
          destination_slug: principal.destinationSlug,
        },
        { destination: principal.destinationSlug },
      );
    },
  );
  return r;
}
