// Runtime proof: a role change or a revocation is read on the next request.
// The same Access token is reused throughout, so only the editor_roles row
// changes: the token stays valid and the answer must follow the database.
import { describe, expect, it } from "vitest";

import { counts, contentState, placeBody } from "../admin/places.test-helper";
import { EDITORS, world } from "../seed.test-helper";
import type { World } from "../seed.test-helper";
import { TOKEN, WHOAMI } from "./route.test-helper";

const LIST = "/v1/admin/destinations/cotijuba/places";

/** The one grant of EDITORS.a on Cotijuba, changed outside the API. */
async function setGrant(w: World, role: "editor" | "admin"): Promise<void> {
  const res = await w.stand
    .prepare(
      "UPDATE editor_roles SET role = ? WHERE email = ? AND destination_id = 'd-a'",
    )
    .bind(role, EDITORS.a)
    .run();
  expect(res.meta.changes, "the seeded grant was updated").toBe(1);
}

/** The grant deleted: the token is still valid, the role is gone. */
async function deleteGrant(w: World): Promise<void> {
  const res = await w.stand
    .prepare(
      "DELETE FROM editor_roles WHERE email = ? AND destination_id = 'd-a'",
    )
    .bind(EDITORS.a)
    .run();
  expect(res.meta.changes, "the seeded grant was deleted").toBe(1);
}

describe("a role held in editor_roles is read on every request", () => {
  it("an upgrade and a revocation apply to the next whoami with the same token", async () => {
    const w = await world();
    const token = await w.token(EDITORS.a);
    const whoami = async () => {
      const res = await w.get(WHOAMI, { headers: { [TOKEN]: token } });
      if (res.status !== 200) return { status: res.status, role: null };
      const body = (await res.json()) as { data: { role: string } };
      return { status: res.status, role: body.data.role };
    };

    expect(await whoami()).toEqual({ status: 200, role: "editor" });
    await setGrant(w, "admin");
    expect(await whoami()).toEqual({ status: 200, role: "admin" });
    await deleteGrant(w);
    expect(await whoami()).toEqual({ status: 403, role: null });
  });

  it("a write allowed by a grant is refused once the grant is gone, leaving no row", async () => {
    const w = await world();
    const token = await w.token(EDITORS.a);
    const post = (slug: string) =>
      w.get(LIST, {
        method: "POST",
        body: JSON.stringify(placeBody({ slug })),
        headers: { [TOKEN]: token, "content-type": "application/json" },
      });

    const before = await counts(w);
    expect((await post("probe-kept")).status).toBe(201);
    const afterWrite = await counts(w);
    expect(afterWrite).toEqual({
      ...before,
      placesA: before.placesA + 1,
      auditA: before.auditA + 1,
    });

    await deleteGrant(w);
    // Every place, media and audit row, contents included, before the refused
    // write: it must come back exactly the same, not merely with the counts.
    const beforeRefused = await contentState(w);
    const refused = await post("probe-refused");
    expect(refused.status).toBe(403);
    expect(await counts(w)).toEqual(afterWrite);
    const afterRefused = await contentState(w);
    expect(afterRefused, "the refused write changed no row").toEqual(
      beforeRefused,
    );
    // The audit count is per destination: no audit row was added for A.
    expect(afterRefused["content_audit.a"]).toHaveLength(afterWrite.auditA);
  });
});
