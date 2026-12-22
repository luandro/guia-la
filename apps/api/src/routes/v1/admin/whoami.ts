import { OPERATIONS, whoamiDataSchema } from "@guia-la/contracts";
import { ApiHono } from "../../../hono";
import { principalOf } from "../../../context";
import { fail, ok } from "../../../envelope";
import { accessAuth, requireRole } from "../../../middleware/auth";
import type { AuthOptions } from "../../../middleware/auth";
import { cache } from "../../../middleware/cache";
import { rateLimit } from "../../../middleware/rate-limit";
import type { CfPlan } from "../../../plan";
import { parseQuery } from "../../../query";
import { adminPlaceRoutes } from "./places";
import { adminMediaRoutes } from "./media";
import { adminPublishRoutes } from "./publish";
import { adminServiceRoutes } from "./services";
import { adminCostRoutes } from "./cost";

/**
 * /v1/admin. Every route here is behind the Access token and a role for the
 * destination in its path.
 */
export function adminRoutes(
  opts: AuthOptions | undefined,
  limits: { plan?: CfPlan; rateLimiter?: unknown } = {},
) {
  const r = new ApiHono();
  // First, so an unknown /v1/admin path is a 401 for a caller without a
  // valid token, never a 404 that says which admin paths exist.
  r.use("*", accessAuth(opts));
  // Then the paid-plan write limit (07-14): a no-op on free or without the
  // binding, and it never sees a request the token check already refused.
  r.use("*", rateLimit(limits.plan ?? "free", limits.rateLimiter));
  r.get(
    "/destinations/:slug/whoami",
    cache("private-no-store"),
    requireRole("editor"),
    (c) => {
      const params = OPERATIONS.getAdminWhoami.params.safeParse(c.req.param());
      if (!params.success) return fail(c, 400, "bad_request");
      const query = parseQuery(c, OPERATIONS.getAdminWhoami.query);
      if (query === null || !query.ok) return fail(c, 400, "bad_request");
      // Who is calling was decided by requireRole; the slug it decided on is the path's.
      const principal = principalOf(c);
      const data = whoamiDataSchema.safeParse({
        email: principal.email,
        role: principal.role,
        destination_slug: principal.destinationSlug,
      });
      if (!data.success) {
        console.error("response dropped", {
          category: "contract_violation",
          kind: "whoami",
        });
        return fail(c, 500, "internal_error");
      }
      return ok(c, data.data, {
        destination: params.data.slug,
        source: "d1",
      });
    },
  );
  // The place routes (07-6a) share this one token check: a request is
  // verified once, whoever handles it.
  r.route("/", adminPlaceRoutes());
  // 07-6b: the publish transitions and the media registration.
  r.route("/", adminPublishRoutes());
  r.route("/", adminMediaRoutes());
  // 08-5c: the editor routes of local services.
  r.route("/", adminServiceRoutes());
  // 07-12: the per-destination cost report (admin of the path's destination).
  r.route("/", adminCostRoutes());
  return r;
}
