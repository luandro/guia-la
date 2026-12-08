// 07-6b: publish and unpublish through /v1/admin. A transition needs a role in
// the path's destination, may be made by the place's creator (or an admin), is
// audited in the same batch, and is visible at once on the public route.
import { seedRows } from "@guia-la/db/test-support";
import { describe, expect, it } from "vitest";

import { EDITORS, world } from "../seed.test-helper";
import type { World } from "../seed.test-helper";
import {
  adminPost,
  auditRows,
  bodyOf as body,
  errorCode as code,
  entry,
  placeBody,
  seedAdminPlaces,
  UUID,
} from "./places.test-helper";
import { adminPublish, adminUnpublish, placeState } from "./writes.test-helper";

const PUBLIC = "/v1/destinations/cotijuba/places";

/** A draft of A holding only a pt-BR entry, in a destination whose default is en. */
async function seedTranslatedOnly(w: World): Promise<string> {
  const id = "3c2d4e6f-8a0b-4c1d-9e2f-3a4b5c6d7e8f";
  await seedRows(w.stand, w.a, "places", [
    {
      id,
      slug: "so-traducao",
      categoryId: "beach",
      lat: 0,
      lng: 0,
      content: { "pt-BR": entry("SEED-A SO TRADUCAO") },
      source: "seed-A",
      sourceUrl: "https://example.invalid/a",
      checkedAt: new Date("2026-11-01T00:00:00.000Z"),
      license: "CC-BY-4.0",
      status: "draft",
    },
  ]);
  return id;
}

describe("POST .../places/:placeId/publish and .../unpublish", () => {
  it("publishes the creator's draft, serves it publicly, then hides it on unpublish", async () => {
    const w = await world();
    const created = await adminPost(
      w,
      "cotijuba",
      EDITORS.a,
      placeBody({ slug: "praia-publicada" }),
    );
    expect(created.status).toBe(201);
    const id = String((await body(created)).data.id);

    const published = await adminPublish(w, "cotijuba", id, EDITORS.a, {
      version: 1,
    });
    const text = await published.text();
    expect(published.status, text).toBe(200);
    expect(JSON.parse(text).data).toMatchObject({
      id,
      status: "published",
      version: 2,
    });
    expect((await w.get(`${PUBLIC}/praia-publicada`)).status).toBe(200);

    const unpublished = await adminUnpublish(w, "cotijuba", id, EDITORS.a, {
      version: 2,
    });
    expect(unpublished.status).toBe(200);
    expect((await body(unpublished)).data).toMatchObject({
      status: "draft",
      version: 3,
    });
    // The public route hides it at once, by slug.
    expect((await w.get(`${PUBLIC}/praia-publicada`)).status).toBe(404);
    expect(await placeState(w, id)).toEqual({ status: "draft", version: 3 });
    // One audit row per write, in order, all in A.
    expect(
      (await auditRows(w)).map((row) => [row.action, row.destination_id]),
    ).toEqual([
      ["create", "d-a"],
      ["publish", "d-a"],
      ["unpublish", "d-a"],
    ]);
  });

  it("an editor cannot change the state of a place they did not create; an admin can", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const denied = await adminPublish(w, "cotijuba", UUID.a.draft, EDITORS.a);
    expect(denied.status).toBe(403);
    expect(await code(denied)).toBe("forbidden");
    expect(await placeState(w, UUID.a.draft)).toEqual({
      status: "draft",
      version: 1,
    });
    expect(
      (await adminPublish(w, "cotijuba", UUID.a.draft, EDITORS.adminA)).status,
    ).toBe(200);
  });

  it("publish without default-locale content is 422 and writes nothing", async () => {
    const w = await world();
    const id = await seedTranslatedOnly(w);
    const res = await adminPublish(w, "cotijuba", id, EDITORS.adminA);
    expect(res.status).toBe(422);
    expect(await code(res)).toBe("unprocessable");
    expect(await placeState(w, id)).toEqual({ status: "draft", version: 1 });
    expect(await auditRows(w)).toHaveLength(0);
  });

  it("a stale version is 409, a place of another destination is 404", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const stale = await adminPublish(
      w,
      "cotijuba",
      UUID.a.draft,
      EDITORS.adminA,
      {
        version: 9,
      },
    );
    expect(stale.status).toBe(409);
    expect(await code(stale)).toBe("conflict");
    const foreign = await adminPublish(w, "cotijuba", UUID.b.draft, EDITORS.a);
    expect(foreign.status).toBe(404);
    expect(await code(foreign)).toBe("not_found");
    expect(await placeState(w, UUID.b.draft)).toEqual({
      status: "draft",
      version: 1,
    });
  });

  it("refuses the wrong state: publish twice, or unpublish a draft", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    expect(
      (await adminPublish(w, "cotijuba", UUID.a.draft, EDITORS.adminA)).status,
    ).toBe(200);
    expect(
      (
        await adminPublish(w, "cotijuba", UUID.a.draft, EDITORS.adminA, {
          version: 2,
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await adminUnpublish(w, "cotijuba", UUID.a.draft, EDITORS.adminA, {
          version: 2,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await adminUnpublish(w, "cotijuba", UUID.a.draft, EDITORS.adminA, {
          version: 3,
        })
      ).status,
    ).toBe(409);
  });

  it("guards: anonymous 401, cross-site 403, non-JSON 400, an unknown body key 400", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    expect(
      (await adminPublish(w, "cotijuba", UUID.a.draft, undefined)).status,
    ).toBe(401);
    expect(
      (
        await adminPublish(
          w,
          "cotijuba",
          UUID.a.draft,
          EDITORS.a,
          { version: 1 },
          { headers: { "sec-fetch-site": "cross-site" } },
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await adminPublish(
          w,
          "cotijuba",
          UUID.a.draft,
          EDITORS.a,
          { version: 1 },
          { headers: { "content-type": "text/plain" } },
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await adminPublish(w, "cotijuba", UUID.a.draft, EDITORS.adminA, {
          version: 1,
          status: "published",
        })
      ).status,
    ).toBe(400);
  });
});
