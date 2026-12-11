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
  SERRA_WHOAMI,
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

  it("does not carry an admin grant over to another destination", async () => {
    const w = await world();
    mountAdminOnly(w);
    const token = await w.token(EDITORS.adminA);

    // The same person also edits Serra: a second grant, for another
    // destination, inserted as the seed does.
    const inserted = await w.stand
      .prepare(
        "INSERT INTO editor_roles (id, email, destination_id, role) VALUES ('role-b-admin-editor', ?, 'd-b', 'editor')",
      )
      .bind(EDITORS.adminA)
      .run();
    expect(inserted.meta.changes, "the extra grant was inserted").toBe(1);

    // The app resolves the Serra grant: the same token is a Serra editor.
    const serraWho = await w.get(SERRA_WHOAMI, {
      headers: await bearing(token),
    });
    expect(serraWho.status).toBe(200);
    expect(
      ((await serraWho.json()) as { data: { role: string } }).data.role,
    ).toBe("editor");

    // One token, two paths: the admin grant of Cotijuba admits there, and the
    // editor grant of Serra never satisfies an admin route.
    const cotijuba = await w.get("/v1/t/cotijuba/admin-only", {
      headers: await bearing(token),
    });
    expect(cotijuba.status).toBe(200);
    const serra = await w.get("/v1/t/serra/admin-only", {
      headers: await bearing(token),
    });
    expect(serra.status).toBe(403);
    expect((await fingerprint(serra)).body).toBe(FORBIDDEN);
  });

  it("reads a downgrade on the next request with the same token", async () => {
    const w = await world();
    mountAdminOnly(w);
    const token = await w.token(EDITORS.adminA);

    const first = await w.get("/v1/t/cotijuba/admin-only", {
      headers: await bearing(token),
    });
    expect(first.status).toBe(200);

    // The grant changed outside the API: admin to editor, the token unchanged.
    const changed = await w.stand
      .prepare(
        "UPDATE editor_roles SET role = 'editor' WHERE email = ? AND destination_id = 'd-a'",
      )
      .bind(EDITORS.adminA)
      .run();
    expect(changed.meta.changes, "the seeded grant was downgraded").toBe(1);

    const next = await w.get("/v1/t/cotijuba/admin-only", {
      headers: await bearing(token),
    });
    expect(next.status).toBe(403);
    expect((await fingerprint(next)).body).toBe(FORBIDDEN);
  });
});
