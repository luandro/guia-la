// A/B cases for every scoped route (spec req. 10). Key: "METHOD path" as in
// ROUTE_TABLE. Each case seeds the same slugs in destinations A (cotijuba) and
// B (serra) and asserts A never sees B, a foreign id is 404, a draft is invisible.
import { expect } from "vitest";

import { TOKEN } from "../auth/route.test-helper";
import { EDITORS, IDS } from "../seed.test-helper";
import type { World } from "../seed.test-helper";

const text = async (res: Response) => JSON.stringify(await res.json());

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
};
