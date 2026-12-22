// A/B cases for every scoped route (spec req. 10). Key: "METHOD path" as in
// ROUTE_TABLE. Each case seeds the same slugs in destinations A (cotijuba) and
// B (serra) and asserts A never sees B, a foreign id is 404, a draft is invisible.
import { expect } from "vitest";

import { seedEditorRole } from "@guia-la/db/test-support";

import { routeIdOf } from "../../src/boat-schedules";

import {
  adminGet,
  adminList,
  adminPatch,
  adminPost,
  bodyOf,
  counts,
  deniedRequest,
  errorCode,
  placeBody,
  seedAdminPlaces,
  UUID,
} from "../admin/places.test-helper";
import { TOKEN } from "../auth/route.test-helper";
import { serviceBody } from "../admin/services.test-helper";
import { EDITORS, IDS, SERVICE } from "../seed.test-helper";
import type { World } from "../seed.test-helper";
import {
  adminMedia,
  adminPublish,
  adminUnpublish,
  mediaBody,
  placeState,
  writeCounts,
} from "../admin/writes.test-helper";

const text = async (res: Response) => JSON.stringify(await res.json());

/**
 * 08-5c: one A/B check for an editor service route. Anonymous is 401; each
 * editor's own call succeeds and never shows the other destination; another
 * destination's service id under the caller's own slug is the same 404 as a
 * missing one; and a role for the other destination is 403.
 */
async function serviceRouteAB(
  w: World,
  method: string,
  suffix: string,
  body: (t: "a" | "b") => unknown,
  idKeyed: boolean,
) {
  const call = async (
    slug: string,
    id: string,
    email: string | undefined,
    payload: unknown,
  ) =>
    w.get(
      `/v1/admin/destinations/${slug}/services` +
        (idKeyed ? `/${id}` : "") +
        suffix,
      {
        method,
        headers: {
          ...(email === undefined ? {} : { [TOKEN]: await w.token(email) }),
          ...(payload === undefined
            ? {}
            : { "content-type": "application/json" }),
        },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      },
    );
  for (const [slug, id] of [
    ["cotijuba", SERVICE.a],
    ["serra", SERVICE.b],
  ] as const) {
    expect((await call(slug, id, undefined, body("a"))).status, slug).toBe(401);
  }
  if (idKeyed) {
    for (const [slug, id, email] of [
      ["cotijuba", SERVICE.b, EDITORS.a],
      ["serra", SERVICE.a, EDITORS.b],
    ] as const) {
      const res = await call(
        slug,
        id,
        email,
        body(slug === "cotijuba" ? "a" : "b"),
      );
      expect(res.status, `${slug}/${id}`).toBe(404);
      expect(await text(res)).not.toMatch(/SEED-/);
    }
  }
  for (const [slug, id, email] of [
    ["cotijuba", SERVICE.a, EDITORS.b],
    ["serra", SERVICE.b, EDITORS.a],
    ["serra", SERVICE.b, EDITORS.adminA],
  ] as const) {
    const res = await call(
      slug,
      id,
      email,
      body(slug === "cotijuba" ? "a" : "b"),
    );
    expect(res.status, `${email} on ${slug}`).toBe(403);
    expect(await text(res)).not.toMatch(/SEED-/);
  }
  const a = await call("cotijuba", SERVICE.a, EDITORS.a, body("a"));
  const b = await call("serra", SERVICE.b, EDITORS.b, body("b"));
  expect(a.status, "A " + method + suffix).toBeLessThan(400);
  expect(b.status, "B " + method + suffix).toBeLessThan(400);
  const [ta, tb] = [await text(a), await text(b)];
  expect(ta).not.toMatch(/SEED-B/);
  expect(ta).not.toContain(SERVICE.b);
  expect(tb).not.toMatch(/SEED-A/);
  expect(tb).not.toContain(SERVICE.a);
}

export const AB_CASES: Record<string, (w: World) => Promise<void>> = {
  "GET /v1/admin/destinations/:slug/whoami": async (w) => {
    const whoami = async (
      slug: string,
      email: string,
      extra: Record<string, string> = {},
    ) =>
      w.get(`/v1/admin/destinations/${slug}/whoami`, {
        headers: { [TOKEN]: await w.token(email), ...extra },
      });
    // Anonymous is 401 on both destinations, before any row is read.
    for (const slug of ["cotijuba", "serra"]) {
      const res = await w.get(`/v1/admin/destinations/${slug}/whoami`);
      expect(res.status, slug).toBe(401);
    }
    // Each editor sees their own principal and their own destination only.
    const a = await whoami("cotijuba", EDITORS.a);
    const b = await whoami("serra", EDITORS.b);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    const [ta, tb] = [await text(a), await text(b)];
    expect(ta).toContain('"destination_slug":"cotijuba"');
    expect(ta).not.toMatch(/serra|"role":"admin"/);
    expect(tb).toContain('"destination_slug":"serra"');
    expect(tb).not.toContain("cotijuba");
    // A Serra editor on a Cotijuba resource is 403 by slug and by id; and the reverse.
    for (const [slug, email] of [
      ["cotijuba", EDITORS.b],
      ["d-a", EDITORS.b],
      ["serra", EDITORS.a],
      ["d-b", EDITORS.a],
    ] as const) {
      const res = await whoami(slug, email);
      expect(res.status, `${email} on ${slug}`).toBe(403);
      expect(await text(res)).not.toMatch(/SEED-|@|cotijuba|serra/);
    }
    // An Access user with no role sees nothing of either.
    for (const slug of ["cotijuba", "serra"]) {
      expect((await whoami(slug, EDITORS.stranger)).status, slug).toBe(403);
    }
    // A destination the client names never widens the grant.
    const spoof = await whoami("serra", EDITORS.a, {
      "x-destination": "cotijuba",
    });
    expect(spoof.status).toBe(403);
  },
  "GET /v1/destinations/:slug": async (w) => {
    const a = await w.get("/v1/destinations/cotijuba");
    const b = await w.get("/v1/destinations/serra");
    const [ta, tb] = [await text(a), await text(b)];
    expect(ta).toContain("SEED-A");
    expect(ta).not.toMatch(/SEED-B|Sao_Paulo/);
    expect(tb).toContain("SEED-B");
    expect(tb).not.toMatch(/SEED-A|Belem/);
  },
  "GET /v1/destinations/:slug/boats/next": async (w) => {
    const [ta, tb] = [
      await text(await w.get("/v1/destinations/cotijuba/boats/next?limit=20")),
      await text(await w.get("/v1/destinations/serra/boats/next?limit=20")),
    ];
    expect(ta).toContain("SEED-A");
    expect(ta).not.toMatch(/SEED-B|DRAFT|Sao_Paulo/);
    expect(tb).toContain("SEED-B");
    expect(tb).not.toMatch(/SEED-A|DRAFT|Belem/);
    // A foreign destination id under the other's path is not found.
    for (const id of ["d-a", "d-b"]) {
      const res = await w.get("/v1/destinations/" + id + "/boats/next");
      expect(res.status, id).toBe(404);
    }
  },
  "GET /v1/destinations/:slug/boats/schedules": async (w) => {
    const [ta, tb] = [
      await text(await w.get("/v1/destinations/cotijuba/boats/schedules")),
      await text(await w.get("/v1/destinations/serra/boats/schedules")),
    ];
    expect(ta).toContain("SEED-A");
    expect(ta).not.toMatch(/SEED-B|seed-B|DRAFT|Sao_Paulo/);
    expect(tb).toContain("SEED-B");
    expect(tb).not.toMatch(/SEED-A|seed-A|DRAFT|Belem/);
    for (const id of ["d-a", "d-b"]) {
      const res = await w.get("/v1/destinations/" + id + "/boats/schedules");
      expect(res.status, id).toBe(404);
    }
  },
  "GET /v1/destinations/:slug/boats/routes/:routeId": async (w) => {
    const [ra, rb] = [
      await routeIdOf("SEED-A pier", "SEED-A island"),
      await routeIdOf("SEED-B pier", "SEED-B island"),
    ];
    const ta = await text(
      await w.get("/v1/destinations/cotijuba/boats/routes/" + ra),
    );
    const tb = await text(
      await w.get("/v1/destinations/serra/boats/routes/" + rb),
    );
    expect(ta).toContain("SEED-A");
    expect(ta).not.toMatch(/SEED-B|seed-B|DRAFT|Sao_Paulo/);
    expect(tb).toContain("SEED-B");
    expect(tb).not.toMatch(/SEED-A|seed-A|DRAFT|Belem/);
    // Each route is not found under the other destination or a foreign id.
    for (const p of [
      "/v1/destinations/cotijuba/boats/routes/" + rb,
      "/v1/destinations/serra/boats/routes/" + ra,
      "/v1/destinations/d-a/boats/routes/" + ra,
    ]) {
      expect((await w.get(p)).status, p).toBe(404);
    }
  },
  "GET /v1/destinations/:slug/tides": async (w) => {
    const [ta, tb] = [
      await text(await w.get("/v1/destinations/cotijuba/tides")),
      await text(await w.get("/v1/destinations/serra/tides")),
    ];
    // Each sees only its own series, source and heights; B's failed fetch
    // status never shows in A, and A's data never shows in B.
    expect(ta).toContain("SEED-A-src");
    expect(ta).not.toMatch(/SEED-B|Sao_Paulo|"height_m":9\./);
    // B's covering series has a failed fetch status: unavailable, nothing of
    // A's data, and A's own answer is not touched by B's failure.
    expect(tb).toContain('"reason":"provider_failed"');
    expect(tb).toContain("2026-12-05T12:00:00.000Z");
    expect(tb).not.toMatch(/SEED-A|Belem|height_m/);
    expect(ta).not.toContain("provider_failed");
    for (const id of ["d-a", "d-b"]) {
      const res = await w.get("/v1/destinations/" + id + "/tides");
      expect(res.status, id).toBe(404);
    }
  },
  "GET /v1/destinations/:slug/services": async (w) => {
    const [ta, tb] = [
      await text(await w.get("/v1/destinations/cotijuba/services?limit=100")),
      await text(await w.get("/v1/destinations/serra/services?limit=100")),
    ];
    expect(ta).toContain("SEED-A");
    expect(ta).not.toMatch(/SEED-B|90000-0200/);
    expect(tb).toContain("SEED-B");
    expect(tb).not.toMatch(/SEED-A|90000-0100/);
    for (const id of ["d-a", "d-b"]) {
      const res = await w.get("/v1/destinations/" + id + "/services");
      expect(res.status, id).toBe(404);
    }
  },
  "GET /v1/destinations/:slug/services/:serviceSlug": async (w) => {
    // Same slug "mototaxi" in both: each destination answers with its own row.
    const a = await text(
      await w.get("/v1/destinations/cotijuba/services/mototaxi"),
    );
    const b = await text(
      await w.get("/v1/destinations/serra/services/mototaxi"),
    );
    expect(a).toContain(SERVICE.a);
    expect(a).not.toMatch(/SEED-B/);
    expect(a).not.toContain(SERVICE.b);
    expect(b).toContain(SERVICE.b);
    expect(b).not.toMatch(/SEED-A/);
    expect(b).not.toContain(SERVICE.a);
  },
  "GET /v1/destinations/:slug/places": async (w) => {
    const [ta, tb] = [
      await text(await w.get("/v1/destinations/cotijuba/places?limit=100")),
      await text(await w.get("/v1/destinations/serra/places?limit=100")),
    ];
    expect(ta).toContain("SEED-A");
    expect(ta).not.toContain("SEED-B");
    expect(tb).toContain("SEED-B");
    expect(tb).not.toContain("SEED-A");
    for (const draft of ["DRAFT", IDS.a.draft, IDS.b.draft]) {
      expect(ta + tb).not.toContain(draft);
    }
    // Category filter and locale never widen the scope.
    const cat = await text(
      await w.get("/v1/destinations/serra/places?category=restaurant"),
    );
    expect(cat).not.toContain("SEED-A");
  },
  "GET /v1/destinations/:slug/places/:placeSlug": async (w) => {
    // Same slug "praia" in both: each destination answers with its own row.
    const a = await text(await w.get("/v1/destinations/cotijuba/places/praia"));
    const b = await text(await w.get("/v1/destinations/serra/places/praia"));
    expect(a).toContain(IDS.a.place);
    expect(a).not.toContain("SEED-B");
    expect(b).toContain(IDS.b.place);
    expect(b).not.toContain("SEED-A");
    // A foreign id presented under the other destination's path is 404.
    for (const [dest, foreign] of [
      ["serra", IDS.a.place],
      ["serra", IDS.a.fonte],
      ["cotijuba", IDS.b.place],
      ["cotijuba", IDS.b.solo],
      ["cotijuba", "solo"],
      ["serra", "fonte"],
    ] as const) {
      const res = await w.get(`/v1/destinations/${dest}/places/${foreign}`);
      expect(res.status, dest + "/" + foreign).toBe(404);
      expect(await text(res)).not.toMatch(/SEED-/);
    }
    // A draft is invisible, by slug and by id, in its own destination.
    for (const [dest, slug] of [
      ["cotijuba", "rascunho"],
      ["cotijuba", IDS.a.draft],
      ["serra", "rascunho"],
      ["serra", IDS.b.draft],
    ] as const) {
      const res = await w.get(`/v1/destinations/${dest}/places/${slug}`);
      expect(res.status, dest + "/" + slug).toBe(404);
    }
  },

  // 07-6a: the admin place routes. The same slug "editor-rascunho" is a draft
  // in both destinations; each row is tagged SEED-A or SEED-B.
  "GET /v1/admin/destinations/:slug/services": (w) =>
    serviceRouteAB(w, "GET", "", () => undefined, false),
  "POST /v1/admin/destinations/:slug/services": (w) =>
    serviceRouteAB(w, "POST", "", (t) => serviceBody(t), false),
  "GET /v1/admin/destinations/:slug/services/:serviceId": (w) =>
    serviceRouteAB(w, "GET", "", () => undefined, true),
  "PATCH /v1/admin/destinations/:slug/services/:serviceId": (w) =>
    serviceRouteAB(
      w,
      "PATCH",
      "",
      () => ({ version: 1, license: "CC0-1.0" }),
      true,
    ),
  "POST /v1/admin/destinations/:slug/services/:serviceId/publish": (w) =>
    serviceRouteAB(w, "POST", "/publish", () => ({ version: 1 }), true),
  "POST /v1/admin/destinations/:slug/services/:serviceId/unpublish": (w) =>
    serviceRouteAB(w, "POST", "/unpublish", () => ({ version: 1 }), true),
  "GET /v1/admin/destinations/:slug/places": async (w) => {
    await seedAdminPlaces(w);
    // Anonymous is 401 on both destinations, before any row is read.
    for (const slug of ["cotijuba", "serra"]) {
      expect((await adminList(w, slug)).status, slug).toBe(401);
    }
    // Each editor sees only the drafts of their own destination.
    const a = await adminList(w, "cotijuba", EDITORS.a);
    const b = await adminList(w, "serra", EDITORS.b);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    const [ta, tb] = [await text(a), await text(b)];
    expect(ta).toContain(UUID.a.draft);
    expect(ta).toContain("SEED-A");
    expect(ta).not.toMatch(new RegExp(`${UUID.b.draft}|SEED-B|serra`));
    expect(tb).toContain(UUID.b.draft);
    expect(tb).toContain("SEED-B");
    expect(tb).not.toMatch(new RegExp(`${UUID.a.draft}|SEED-A|cotijuba`));
    // A role for the other destination, or no role at all, is 403.
    for (const [slug, email] of [
      ["cotijuba", EDITORS.b],
      ["cotijuba", EDITORS.stranger],
      ["serra", EDITORS.a],
      ["serra", EDITORS.adminA],
    ] as const) {
      const res = await adminList(w, slug, email);
      expect(res.status, `${email} on ${slug}`).toBe(403);
    }
    // A destination the client names never widens the grant.
    const header = await adminList(w, "serra", EDITORS.a, {
      headers: { "x-destination": "cotijuba" },
    });
    expect(header.status).toBe(403);
    const query = await w.get(
      "/v1/admin/destinations/serra/places?destination=cotijuba",
      {
        headers: { [TOKEN]: await w.token(EDITORS.a) },
      },
    );
    expect(query.status).toBe(403);
  },

  "POST /v1/admin/destinations/:slug/places": async (w) => {
    await seedAdminPlaces(w);
    // Anonymous is 401 with any body.
    await deniedRequest(
      w,
      () => adminPost(w, "cotijuba", undefined, placeBody()),
      401,
      "anonymous POST",
    );
    const before = await counts(w);
    // A stranger, or the other destination's editor, is 403 and learns nothing.
    for (const [slug, email] of [
      ["cotijuba", EDITORS.stranger],
      ["cotijuba", EDITORS.b],
      ["serra", EDITORS.a],
      ["serra", EDITORS.adminA],
    ] as const) {
      const denied = await deniedRequest(
        w,
        () => adminPost(w, slug, email, placeBody()),
        403,
        `${email} on ${slug}`,
      );
      expect(await text(denied)).not.toMatch(/SEED-|@|cotijuba|serra/);
    }
    // A denied write leaves both destinations' places and audit rows alone.
    expect(await counts(w)).toEqual(before);
    // The body never names the destination: the path's is the only one.
    const smuggled = await deniedRequest(
      w,
      () =>
        adminPost(w, "cotijuba", EDITORS.a, {
          ...placeBody(),
          destination_id: "d-b",
        }),
      400,
      "smuggled destination",
    );
    expect(await errorCode(smuggled)).toBe("bad_request");
    expect(await counts(w)).toEqual(before);
    // An editor creates in their own destination only: the new place is in
    // A's list, and B's editor cannot reach it by slug or by id.
    const created = await adminPost(w, "cotijuba", EDITORS.a, placeBody());
    expect(created.status).toBe(201);
    const id = String((await bodyOf(created)).data.id);
    expect(await text(await adminList(w, "cotijuba", EDITORS.a))).toContain(id);
    expect(await text(await adminList(w, "serra", EDITORS.b))).not.toContain(
      id,
    );
    expect((await adminGet(w, "cotijuba", id, EDITORS.b)).status).toBe(403);
    expect((await adminGet(w, "serra", id, EDITORS.b)).status).toBe(404);
  },

  "GET /v1/admin/destinations/:slug/places/:placeId": async (w) => {
    await seedAdminPlaces(w);
    // Anonymous is 401 on both destinations.
    for (const slug of ["cotijuba", "serra"]) {
      expect((await adminGet(w, slug, UUID.a.draft)).status, slug).toBe(401);
    }
    // Each editor reads their own draft and never the other's.
    const own = await adminGet(w, "cotijuba", UUID.a.draft, EDITORS.a);
    expect(own.status).toBe(200);
    const read = await text(own);
    expect(read).toContain("SEED-A");
    expect(read).not.toMatch(/SEED-B|serra/);
    // A foreign id under the caller's own destination is 404, the same
    // answer as a missing id.
    for (const [slug, placeId, email] of [
      ["cotijuba", UUID.b.draft, EDITORS.a],
      ["cotijuba", UUID.missing, EDITORS.a],
      ["serra", UUID.a.draft, EDITORS.b],
      ["serra", UUID.missing, EDITORS.b],
    ] as const) {
      const res = await adminGet(w, slug, placeId, email);
      expect(res.status, `${slug}/${placeId}`).toBe(404);
      expect(await text(res)).not.toMatch(/SEED-/);
    }
    // The other destination's slug is 403, and says nothing about the place.
    for (const [slug, placeId, email] of [
      ["cotijuba", UUID.a.draft, EDITORS.b],
      ["cotijuba", UUID.a.draft, EDITORS.stranger],
      ["serra", UUID.b.draft, EDITORS.a],
      ["serra", UUID.b.draft, EDITORS.adminA],
    ] as const) {
      const res = await adminGet(w, slug, placeId, email);
      expect(res.status, `${email} on ${slug}`).toBe(403);
      expect(await text(res)).not.toMatch(/SEED-|editor-/);
    }
  },

  "PATCH /v1/admin/destinations/:slug/places/:placeId": async (w) => {
    await seedAdminPlaces(w);
    const patch = { version: 1, source: "PATCHED-BY-EDITOR" };
    // Anonymous is 401 on both destinations.
    for (const [slug, placeId] of [
      ["cotijuba", UUID.a.draft],
      ["serra", UUID.b.draft],
    ] as const) {
      await deniedRequest(
        w,
        () => adminPatch(w, slug, placeId, undefined, patch),
        401,
        `${slug} anonymous PATCH`,
      );
    }
    const before = await counts(w);
    // The other destination's slug is 403.
    for (const [slug, placeId, email] of [
      ["cotijuba", UUID.a.draft, EDITORS.b],
      ["cotijuba", UUID.a.draft, EDITORS.stranger],
      ["serra", UUID.b.draft, EDITORS.a],
      ["serra", UUID.b.draft, EDITORS.adminA],
    ] as const) {
      const denied = await deniedRequest(
        w,
        () => adminPatch(w, slug, placeId, email, patch),
        403,
        `${email} on ${slug}`,
      );
      expect(await text(denied)).not.toMatch(/SEED-|PATCHED/);
    }
    // A foreign id under the caller's own slug, or a missing one, is 404.
    for (const [slug, placeId, email] of [
      ["cotijuba", UUID.b.draft, EDITORS.a],
      ["serra", UUID.a.draft, EDITORS.b],
      ["cotijuba", UUID.missing, EDITORS.a],
    ] as const) {
      await deniedRequest(
        w,
        () => adminPatch(w, slug, placeId, email, patch),
        404,
        `${slug}/${placeId}`,
      );
    }
    // A denied write leaves the places and the audit table as they were.
    expect(await counts(w)).toEqual(before);
    // Each editor updates their own draft; a row only ever carries the change
    // made under its own destination.
    const sides = [
      ["cotijuba", UUID.a.draft, EDITORS.a, "SEED-A", "SEED-B"],
      ["serra", UUID.b.draft, EDITORS.b, "SEED-B", "SEED-A"],
    ] as const;
    for (const [slug, placeId, email, own, foreign] of sides) {
      const res = await adminPatch(w, slug, placeId, email, {
        ...patch,
        content: {
          en: {
            name: own + " PATCHED",
            summary: "s",
            machineTranslated: false,
          },
        },
      });
      expect(res.status, slug).toBe(200);
      const answered = await text(res);
      expect(answered).toContain(own + " PATCHED");
      expect(answered).not.toContain(foreign + " PATCHED");
    }
    // Stored as answered.
    for (const [slug, placeId, email, own, foreign] of sides) {
      const read = await text(await adminGet(w, slug, placeId, email));
      expect(read, slug).toContain(own + " PATCHED");
      expect(read, slug).not.toContain(foreign + " PATCHED");
    }
    // Two writes, two audit rows: one per destination.
    expect(await counts(w)).toEqual({
      ...before,
      auditA: before.auditA + 1,
      auditB: before.auditB + 1,
    });
  },

  // 07-6b: the publish transitions and the media registration.
  "POST /v1/admin/destinations/:slug/places/:placeId/publish": async (w) => {
    await seedAdminPlaces(w);
    for (const [slug, id] of [
      ["cotijuba", UUID.a.draft],
      ["serra", UUID.b.draft],
    ] as const) {
      await deniedRequest(
        w,
        () => adminPublish(w, slug, id, undefined),
        401,
        `${slug} anonymous publish`,
      );
    }
    const before = await counts(w);
    for (const [slug, id, email] of [
      ["cotijuba", UUID.a.draft, EDITORS.b],
      ["serra", UUID.b.draft, EDITORS.a],
      ["cotijuba", UUID.a.draft, EDITORS.stranger],
    ] as const) {
      await deniedRequest(
        w,
        () => adminPublish(w, slug, id, email),
        403,
        `${email} on ${slug}`,
      );
    }
    // A foreign id under the caller's own destination is the same 404 as a miss,
    // in both directions.
    for (const [slug, id, email] of [
      ["cotijuba", UUID.b.draft, EDITORS.a],
      ["serra", UUID.a.draft, EDITORS.b],
    ] as const) {
      await deniedRequest(
        w,
        () => adminPublish(w, slug, id, email),
        404,
        `${slug}/${id}`,
      );
    }
    // Every denied transition left both destinations' places and audit rows alone.
    expect(await counts(w)).toEqual(before);
    // An admin publishes A's draft: A changes, B does not.
    expect(
      (await adminPublish(w, "cotijuba", UUID.a.draft, EDITORS.adminA)).status,
    ).toBe(200);
    expect(await placeState(w, UUID.a.draft)).toEqual({
      status: "published",
      version: 2,
    });
    expect(await placeState(w, UUID.b.draft)).toEqual({
      status: "draft",
      version: 1,
    });
  },

  "POST /v1/admin/destinations/:slug/places/:placeId/unpublish": async (w) => {
    await seedAdminPlaces(w);
    for (const [slug, id] of [
      ["cotijuba", UUID.a.draft],
      ["serra", UUID.b.draft],
    ] as const) {
      await deniedRequest(
        w,
        () => adminUnpublish(w, slug, id, undefined),
        401,
        `${slug} anonymous unpublish`,
      );
    }
    const before = await counts(w);
    for (const [slug, id, email] of [
      ["cotijuba", UUID.a.draft, EDITORS.b],
      ["serra", UUID.b.draft, EDITORS.a],
      ["cotijuba", UUID.a.draft, EDITORS.stranger],
    ] as const) {
      await deniedRequest(
        w,
        () => adminUnpublish(w, slug, id, email),
        403,
        `${email} on ${slug}`,
      );
    }
    for (const [slug, id, email] of [
      ["cotijuba", UUID.b.draft, EDITORS.a],
      ["serra", UUID.a.draft, EDITORS.b],
    ] as const) {
      await deniedRequest(
        w,
        () => adminUnpublish(w, slug, id, email),
        404,
        `${slug}/${id}`,
      );
    }
    // Every denied transition left both destinations' places and audit rows alone.
    expect(await counts(w)).toEqual(before);
    // Publish then unpublish A's draft; B's stays a draft at version 1.
    expect(
      (await adminPublish(w, "cotijuba", UUID.a.draft, EDITORS.adminA)).status,
    ).toBe(200);
    expect(
      (
        await adminUnpublish(w, "cotijuba", UUID.a.draft, EDITORS.adminA, {
          version: 2,
        })
      ).status,
    ).toBe(200);
    expect(await placeState(w, UUID.a.draft)).toEqual({
      status: "draft",
      version: 3,
    });
    expect(await placeState(w, UUID.b.draft)).toEqual({
      status: "draft",
      version: 1,
    });
  },

  "POST /v1/admin/destinations/:slug/places/:placeId/media": async (w) => {
    await seedAdminPlaces(w);
    for (const [slug, id] of [
      ["cotijuba", UUID.a.draft],
      ["serra", UUID.b.draft],
    ] as const) {
      await deniedRequest(
        w,
        () => adminMedia(w, slug, id, undefined),
        401,
        `${slug} anonymous media`,
      );
    }
    const before = await writeCounts(w);
    for (const [slug, id, email] of [
      ["cotijuba", UUID.a.draft, EDITORS.b],
      ["serra", UUID.b.draft, EDITORS.a],
      ["cotijuba", UUID.a.draft, EDITORS.stranger],
    ] as const) {
      await deniedRequest(
        w,
        () => adminMedia(w, slug, id, email),
        403,
        `${email} on ${slug}`,
      );
    }
    for (const [slug, id, email] of [
      ["cotijuba", UUID.b.draft, EDITORS.a],
      ["serra", UUID.a.draft, EDITORS.b],
    ] as const) {
      await deniedRequest(
        w,
        () =>
          adminMedia(
            w,
            slug,
            id,
            email,
            mediaBody({
              // The route checks the body before the place: serra's default
              // locale is pt-BR, so both entries are present.
              alt: {
                en: { text: "the beach", machineTranslated: false },
                "pt-BR": { text: "a praia", machineTranslated: false },
              },
            }),
          ),
        404,
        `${slug}/${id}`,
      );
    }
    // Every denied write left both destinations' media and audit rows alone.
    expect(await writeCounts(w)).toEqual(before);
    // A registration lands in A only: one media row and one audit row.
    expect(
      (await adminMedia(w, "cotijuba", UUID.a.draft, EDITORS.a)).status,
    ).toBe(201);
    expect(await writeCounts(w)).toEqual({
      ...before,
      mediaA: before.mediaA + 1,
      auditA: before.auditA + 1,
    });
  },

  // 07-12: the cost report. Both partitions are verified positively: an admin
  // of A reads A's row, an admin of B reads B's, each blind to the other.
  "GET /v1/admin/destinations/:slug/cost": async (w) => {
    const adminB = "admin-b@example.org";
    await seedEditorRole(w.stand, w.b, {
      id: "role-b-admin",
      email: adminB,
      role: "admin",
    });
    const cost = async (
      slug: string,
      email?: string,
      extra: Record<string, string> = {},
    ) =>
      w.get(`/v1/admin/destinations/${slug}/cost`, {
        headers: {
          ...(email === undefined ? {} : { [TOKEN]: await w.token(email) }),
          ...extra,
        },
      });
    // Anonymous is 401 on both, before any destination is read.
    for (const slug of ["cotijuba", "serra"]) {
      expect((await cost(slug)).status, slug).toBe(401);
    }
    // An editor is not an admin, an admin of one destination has nothing in
    // the other, and a stranger has no role at all.
    for (const [slug, email] of [
      ["cotijuba", EDITORS.a],
      ["serra", EDITORS.b],
      ["cotijuba", EDITORS.stranger],
      ["serra", EDITORS.adminA],
      ["cotijuba", adminB],
    ] as const) {
      expect((await cost(slug, email)).status, `${email} on ${slug}`).toBe(403);
    }
    // Traffic: one scoped read of A and two of B.
    await w.get("/v1/destinations/cotijuba/places");
    await w.get("/v1/destinations/serra/places");
    await w.get("/v1/destinations/serra/places");
    const PLACES = "GET /v1/destinations/:slug/places";
    const a = await cost("cotijuba", EDITORS.adminA);
    expect(a.status).toBe(200);
    const ta = await text(a);
    expect(ta).toContain(PLACES);
    const rowsA = JSON.parse(ta).data.rows as {
      route: string;
      requests: number;
    }[];
    expect(rowsA.find((r) => r.route === PLACES)?.requests).toBe(1);
    expect(ta).not.toMatch(/serra|d-b/);
    const b = await cost("serra", adminB);
    expect(b.status).toBe(200);
    const tb = await text(b);
    const rowsB = JSON.parse(tb).data.rows as {
      route: string;
      requests: number;
    }[];
    expect(rowsB.find((r) => r.route === PLACES)?.requests).toBe(2);
    expect(tb).not.toContain("cotijuba");
    // Reading the report never adds to it: A's row is still one request.
    const again = await cost("cotijuba", EDITORS.adminA);
    const rowsAgain = JSON.parse(await text(again)).data.rows as {
      route: string;
      requests: number;
    }[];
    expect(rowsAgain.find((r) => r.route === PLACES)?.requests).toBe(1);
    // A query or a header naming another destination never widens the grant.
    const widened = await cost("cotijuba", EDITORS.adminA, {
      "x-destination": "serra",
    });
    expect(widened.status).toBe(200);
    expect(await text(widened)).not.toMatch(/serra|d-b/);
    const query = "/v1/admin/destinations/cotijuba/cost?destination=serra";
    expect(
      (
        await w.get(query, {
          headers: { [TOKEN]: await w.token(EDITORS.adminA) },
        })
      ).status,
    ).toBe(400);
  },
};
