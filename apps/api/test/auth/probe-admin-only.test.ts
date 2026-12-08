// Runtime proof: the admin-only branch of requireRole (granted() with
// required === "admin"). The route is mounted here, on the test app, so only
// the middleware decides who gets in: an editor satisfies an editor route,
// never an admin one.
import { describe, expect, it } from "vitest";

import { principalOf } from "../../src/context";
import { accessAuth, requireRole } from "../../src/middleware/auth";
import { EDITORS, world } from "../seed.test-helper";
import type { World } from "../seed.test-helper";
import {
  bearing,
  fingerprint,
  FORBIDDEN,
  UNAUTHORIZED,
} from "./route.test-helper";

function mountAdminOnly(w: World): void {
  w.app.get(
    "/v1/t/:slug/admin-only",
    accessAuth(w.auth),
    requireRole("admin"),
    (c) => c.json({ principal: principalOf(c) }),
  );
}

describe("requireRole('admin')", () => {
  it("admits only the admin of the destination in the path", async () => {
    const w = await world();
    mountAdminOnly(w);

    // The admin of the destination gets in, and the principal is the caller's.
    const admin = await w.get("/v1/t/cotijuba/admin-only", {
      headers: await bearing(w.token(EDITORS.adminA)),
    });
    expect(admin.status).toBe(200);
    expect(await admin.json()).toEqual({
      principal: {
        email: EDITORS.adminA,
        destinationSlug: "cotijuba",
        role: "admin",
        roleId: "role-a-admin",
      },
    });

    // Everyone else is the same 403: an editor of this destination (an
    // editor grant never satisfies an admin route), a verified email with no
    // role at all, and an admin of another destination.
    for (const [name, slug, email] of [
      ["an editor of the destination", "cotijuba", EDITORS.a],
      ["a verified email with no role", "cotijuba", EDITORS.stranger],
      ["an admin of another destination", "serra", EDITORS.adminA],
    ] as const) {
      const res = await w.get(`/v1/t/${slug}/admin-only`, {
        headers: await bearing(w.token(email)),
      });
      expect(res.status, name).toBe(403);
      expect((await fingerprint(res)).body, name).toBe(FORBIDDEN);
    }

    // No token: refused before the role is ever looked up.
    const anonymous = await w.get("/v1/t/cotijuba/admin-only");
    expect(anonymous.status).toBe(401);
    expect((await fingerprint(anonymous)).body).toBe(UNAUTHORIZED);
  });
});
