import {
  destinationResponseSchema,
  errorEnvelopeSchema,
  placeListResponseSchema,
  placeResponseSchema,
} from "@guia-la/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { FIXED_NOW, IDS, world } from "./seed.test-helper";
import type { World } from "./seed.test-helper";

let w: World;
beforeEach(async () => {
  w = await world();
});

const PUBLIC_SHORT = "public, max-age=60";

async function expectError(res: Response, status: number, code: string) {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  const body = errorEnvelopeSchema.parse(JSON.parse(text));
  expect(body.error.code).toBe(code);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(body.error.requestId).toBe(res.headers.get("x-request-id"));
}

describe("GET /v1/destinations/:slug", () => {
  it("returns the destination, contract-valid, public-short", async () => {
    const res = await w.get("/v1/destinations/cotijuba");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_SHORT);
    const body = destinationResponseSchema.parse(await res.json());
    expect(body.data).toEqual({
      slug: "cotijuba",
      name: "SEED-A destination",
      default_locale: "en",
      locales: ["en", "pt-BR"],
      timezone: "America/Belem",
      flags: { boats: true },
    });
    expect(body.meta).toEqual({
      destination: "cotijuba",
      locale: "en",
      fallback: false,
      generated_at: FIXED_NOW.toISOString(),
      source: "d1",
      valid_until: null,
      cache: "public-short",
    });
  });

  it("is 404 for an unknown slug and 400 for a malformed one", async () => {
    await expectError(
      await w.get("/v1/destinations/nowhere"),
      404,
      "not_found",
    );
    for (const bad of ["Cotijuba", "a_b", "-a", "a--b", "x".repeat(101)]) {
      await expectError(
        await w.get("/v1/destinations/" + bad),
        400,
        "bad_request",
      );
    }
  });

  it("rejects any query parameter (no cache-busting variants)", async () => {
    await expectError(
      await w.get("/v1/destinations/cotijuba?x=1"),
      400,
      "bad_request",
    );
  });

  it("documents request ids: header only, never in the cacheable body", async () => {
    const res = await w.get("/v1/destinations/cotijuba", {
      headers: { "x-request-id": "req-1" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-request-id")).toBe("req-1");
    expect(JSON.stringify(await res.json())).not.toContain("req-1");
  });
});

describe("GET /v1/destinations/:slug/places", () => {
  const list = async (q = "", dest = "cotijuba") => {
    const res = await w.get(`/v1/destinations/${dest}/places${q}`);
    expect(res.status, await res.clone().text()).toBe(200);
    return placeListResponseSchema.parse(await res.json());
  };

  it("serves published places only, ordered by slug, with provenance", async () => {
    const res = await w.get("/v1/destinations/cotijuba/places");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_SHORT);
    const body = placeListResponseSchema.parse(await res.json());
    expect(body.data.map((p) => p.slug)).toEqual([
      "cafe",
      "fonte",
      "mista",
      "praia",
    ]);
    const praia = body.data[3]!;
    expect(praia).toMatchObject({
      id: IDS.a.place,
      category_id: "beach",
      location: { lat: -1.2, lng: -48.6 },
      source: "seed-A",
      license: "CC-BY-4.0",
      checked_at: "2026-11-01T00:00:00.000Z",
    });
    expect(body.meta).toMatchObject({
      destination: "cotijuba",
      locale: "en",
      fallback: false,
      source: "d1",
      valid_until: null,
      cache: "public-short",
    });
    expect(JSON.stringify(body)).not.toMatch(/DRAFT|orphan|SEED-B/);
  });

  it("falls back per field with its own marker and keeps machineTranslated", async () => {
    const body = await list("?locale=pt-BR");
    const bySlug = Object.fromEntries(body.data.map((p) => [p.slug, p]));
    expect(bySlug.praia!.name).toEqual({
      value: "SEED-A praia pt",
      locale: "pt-BR",
      fallback: false,
      machineTranslated: true,
    });
    expect(bySlug.praia!.summary.machineTranslated).toBe(true);
    expect(bySlug.fonte!.name).toEqual({
      value: "SEED-A fonte en",
      locale: "en",
      fallback: true,
      machineTranslated: false,
    });
    expect(bySlug.fonte!.summary.fallback).toBe(true);
    expect(body.meta.locale).toBe("pt-BR");
    expect(body.meta.fallback).toBe(true);
  });

  it("meta.fallback is false when nothing fell back; default locale is the destination's", async () => {
    expect((await list("?locale=en")).meta.fallback).toBe(false);
    const b = await list("", "serra");
    expect(b.meta.locale).toBe("pt-BR");
    expect(b.meta.fallback).toBe(false);
  });

  it("is 400 unsupported_locale, never a silent default", async () => {
    for (const q of [
      "?locale=xx",
      "?locale=",
      "?locale=es",
      "?locale=EN",
      "?locale=en&locale=pt-BR",
    ]) {
      const res = await w.get("/v1/destinations/cotijuba/places" + q);
      expect(res.status, q).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const code = errorEnvelopeSchema.parse(await res.json()).error.code;
      expect(["unsupported_locale", "bad_request"], q).toContain(code);
    }
    await expectError(
      await w.get("/v1/destinations/cotijuba/places?locale=xx"),
      400,
      "unsupported_locale",
    );
  });

  it("validates limit as an integer 1..100, default 50", async () => {
    for (const bad of [
      "0",
      "101",
      "-1",
      "1.5",
      "abc",
      "",
      "1e1",
      "0x10",
      " 5",
      "1&limit=2",
    ]) {
      const res = await w.get("/v1/destinations/cotijuba/places?limit=" + bad);
      expect(res.status, "limit=" + bad).toBe(400);
      expect(errorEnvelopeSchema.parse(await res.json()).error.code).toBe(
        "bad_request",
      );
    }
    expect((await list("?limit=1")).data).toHaveLength(1);
    expect((await list("?limit=100")).data).toHaveLength(4);
    expect((await list("?limit=1")).data[0]!.slug).toBe("cafe");
  });

  it("filters by category, an unknown category is an empty list, a malformed one is 400", async () => {
    expect(
      (await list("?category=restaurant")).data.map((p) => p.slug),
    ).toEqual(["cafe"]);
    expect(
      (await list("?category=beach&limit=1")).data.map((p) => p.slug),
    ).toEqual(["fonte"]);
    expect((await list("?category=nope")).data).toEqual([]);
    await expectError(
      await w.get("/v1/destinations/cotijuba/places?category=Bad%20Cat"),
      400,
      "bad_request",
    );
  });

  it("rejects unknown query parameters", async () => {
    await expectError(
      await w.get("/v1/destinations/cotijuba/places?cb=123"),
      400,
      "bad_request",
    );
  });

  it("is 404 for an unknown destination and 400 for a malformed slug", async () => {
    await expectError(
      await w.get("/v1/destinations/nowhere/places"),
      404,
      "not_found",
    );
    await expectError(
      await w.get("/v1/destinations/Bad_Slug/places"),
      400,
      "bad_request",
    );
  });

  it("never serves a published place without default-locale text", async () => {
    const all = await list("?limit=100");
    expect(all.data.map((p) => p.id)).not.toContain(IDS.a.orphan);
  });

  it("sets no cookie and varies the cache key by locale through the URL", async () => {
    const en = await w.get("/v1/destinations/cotijuba/places?locale=en");
    const pt = await w.get("/v1/destinations/cotijuba/places?locale=pt-BR");
    expect(en.headers.get("set-cookie")).toBeNull();
    expect(en.headers.get("vary") ?? "").toMatch(/accept-language/i);
    expect(await en.text()).not.toBe(await pt.text());
  });
});

describe("GET /v1/destinations/:slug/places/:placeSlug", () => {
  it("returns one place, contract-valid, with the exact cache header", async () => {
    const res = await w.get("/v1/destinations/cotijuba/places/praia");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PUBLIC_SHORT);
    const body = placeResponseSchema.parse(await res.json());
    expect(body.data.id).toBe(IDS.a.place);
    expect(body.data.name.value).toBe("SEED-A praia en");
    expect(body.meta.destination).toBe("cotijuba");
  });

  it("applies field-level fallback and unsupported locale", async () => {
    const res = await w.get(
      "/v1/destinations/cotijuba/places/fonte?locale=pt-BR",
    );
    const body = placeResponseSchema.parse(await res.json());
    expect(body.data.name).toMatchObject({ locale: "en", fallback: true });
    expect(body.meta).toMatchObject({ locale: "pt-BR", fallback: true });
    await expectError(
      await w.get("/v1/destinations/cotijuba/places/fonte?locale=xx"),
      400,
      "unsupported_locale",
    );
  });

  it("keeps v1 list and detail responses unchanged unless details are requested", async () => {
    const path = "/v1/destinations/cotijuba/places";
    const read = async () =>
      Promise.all(
        [path, path + "/praia"].map(async (url) => {
          const response = await w.get(url + "?locale=pt-BR");
          expect(response.status).toBe(200);
          return response.json();
        }),
      );
    const before = await read();
    await w.stand
      .prepare("UPDATE places SET details = ? WHERE id = ?")
      .bind(
        JSON.stringify({
          offers: ["food"],
          tips: { en: "Bring water." },
          howToGetThere: { en: "Walk." },
        }),
        IDS.a.place,
      )
      .run();
    expect(await read()).toEqual(before);
    for (const url of [
      path,
      path + "/praia",
      "/v1/destinations/cotijuba/services",
      "/v1/destinations/cotijuba/services/cafe",
    ]) {
      await expectError(
        await w.get(
          url + (url.includes("/services") ? "?details=1" : "?details=2"),
        ),
        400,
        "bad_request",
      );
    }
  });

  it("serves offers, localized how_to_get_there and tips, marking missing translations as fallback", async () => {
    await w.stand
      .prepare("UPDATE places SET details = ? WHERE id = ?")
      .bind(
        JSON.stringify({
          offers: ["toilets", "shade", "pix"],
          howToGetThere: {
            en: "Walk 15 min from the pier.",
            "pt-BR": "Caminhe 15 min do trapiche.",
          },
          tips: {
            en: "Bring water.",
          },
        }),
        IDS.a.place,
      )
      .run();
    const enRes = await w.get(
      "/v1/destinations/cotijuba/places/praia?details=1&locale=en",
    );
    const enBody = placeResponseSchema.parse(await enRes.json());
    expect(enBody.data).toMatchObject({
      offers: ["toilets", "shade", "pix"],
      how_to_get_there: {
        value: "Walk 15 min from the pier.",
        locale: "en",
        fallback: false,
        machineTranslated: false,
      },
      tips: {
        value: "Bring water.",
        locale: "en",
        fallback: false,
        machineTranslated: false,
      },
    });

    // pt-BR has howToGetThere, lacks tips (falls back to default locale en).
    const ptRes = await w.get(
      "/v1/destinations/cotijuba/places/praia?details=1&locale=pt-BR",
    );
    const ptBody = placeResponseSchema.parse(await ptRes.json());
    expect(ptBody.data).toMatchObject({
      how_to_get_there: {
        value: "Caminhe 15 min do trapiche.",
        locale: "pt-BR",
        fallback: false,
        machineTranslated: false,
      },
      tips: {
        value: "Bring water.",
        locale: "en",
        fallback: true,
        machineTranslated: false,
      },
    });
    expect(ptBody.meta.fallback).toBe(true);

    // A place with NULL details omits the optional fields.
    const plainRes = await w.get(
      "/v1/destinations/cotijuba/places/cafe?details=1&locale=en",
    );
    const plainBody = placeResponseSchema.parse(await plainRes.json());
    expect(plainBody.data).not.toHaveProperty("offers");
    expect(plainBody.data).not.toHaveProperty("how_to_get_there");
    expect(plainBody.data).not.toHaveProperty("tips");
  });

  it("keeps serving a place whose stored details hold future offers, keys or locales", async () => {
    await w.stand
      .prepare("UPDATE places SET details = ? WHERE id = ?")
      .bind(
        JSON.stringify({
          offers: ["toilets", "future_offer", "pix"],
          futureKey: { v: 1 },
          howToGetThere: { en: "Walk from the pier.", ja: "未来" },
          tips: { en: "Bring water." },
        }),
        IDS.a.place,
      )
      .run();

    const detailRes = await w.get(
      "/v1/destinations/cotijuba/places/praia?details=1&locale=en",
    );
    expect(detailRes.status).toBe(200);
    const detailBody = placeResponseSchema.parse(await detailRes.json());
    expect(detailBody.data).toMatchObject({
      offers: ["toilets", "pix"],
      how_to_get_there: {
        value: "Walk from the pier.",
        locale: "en",
        fallback: false,
        machineTranslated: false,
      },
      tips: {
        value: "Bring water.",
        locale: "en",
        fallback: false,
        machineTranslated: false,
      },
    });

    const listRes = await w.get(
      "/v1/destinations/cotijuba/places?details=1&locale=en&limit=100",
    );
    expect(listRes.status).toBe(200);
    const listBody = placeListResponseSchema.parse(await listRes.json());
    expect(listBody.data.find((p) => p.id === IDS.a.place)?.offers).toEqual([
      "toilets",
      "pix",
    ]);
    expect(listBody.data.map((p) => p.id)).toContain(IDS.a.place);
  });

  it("keeps serving a place whose stored details are malformed", async () => {
    await w.stand
      .prepare("UPDATE places SET details = ? WHERE id = ?")
      .bind(
        JSON.stringify({ offers: "not-an-array", howToGetThere: 42 }),
        IDS.a.place,
      )
      .run();

    const res = await w.get(
      "/v1/destinations/cotijuba/places/praia?details=1&locale=en",
    );
    expect(res.status).toBe(200);
    const body = placeResponseSchema.parse(await res.json());
    expect(body.data.offers).toBeUndefined();
    expect(body.data.how_to_get_there).toBeUndefined();
    expect(body.data.name.value).toBe("SEED-A praia en");
  });

  it("a draft is 404 by slug and by id; so is an unservable place", async () => {
    await expectError(
      await w.get("/v1/destinations/cotijuba/places/rascunho"),
      404,
      "not_found",
    );
    await expectError(
      await w.get("/v1/destinations/cotijuba/places/" + IDS.a.draft),
      404,
      "not_found",
    );
    await expectError(
      await w.get("/v1/destinations/cotijuba/places/orfa"),
      404,
      "not_found",
    );
  });

  it("is 404 for an unknown place and 400 for a malformed slug", async () => {
    await expectError(
      await w.get("/v1/destinations/cotijuba/places/nope"),
      404,
      "not_found",
    );
    await expectError(
      await w.get("/v1/destinations/cotijuba/places/Bad_Slug"),
      400,
      "bad_request",
    );
  });
});

describe("07-4a review round", () => {
  const get = (p: string, init?: RequestInit) =>
    w.get("/v1/destinations/" + p, init);
  const json = async (res: Response) => JSON.parse(await res.text());

  it("serves no translation of a place without a valid default-locale entry", async () => {
    const list = await get("cotijuba/places?locale=pt-BR&limit=100");
    expect(
      (await json(list)).data.map((p: { id: string }) => p.id),
    ).not.toContain(IDS.a.orphan);
    await expectError(
      await get("cotijuba/places/orfa?locale=pt-BR"),
      404,
      "not_found",
    );
  });

  it("omitted rows never displace eligible ones under the limit", async () => {
    const res = await get("cotijuba/places?limit=4");
    const slugs = (await json(res)).data.map((p: { slug: string }) => p.slug);
    expect(slugs).toEqual(["cafe", "fonte", "mista", "praia"]);
  });

  it("rejects __proto__, constructor and prototype query keys", async () => {
    for (const q of [
      "__proto__=x",
      "__proto__=1&__proto__=2",
      "constructor=x",
      "prototype=x",
    ]) {
      for (const p of [
        "cotijuba",
        "cotijuba/places",
        "cotijuba/places/praia",
      ]) {
        await expectError(await get(p + "?" + q), 400, "bad_request");
      }
    }
  });

  it("localizes each field on its own, keeping the supplying entry's marker", async () => {
    const res = await get("cotijuba/places/mista?locale=pt-BR");
    const { data, meta } = await json(res);
    expect(data.name).toEqual({
      value: "SEED-A mista pt",
      locale: "pt-BR",
      fallback: false,
      machineTranslated: true,
    });
    expect(data.summary).toEqual({
      value: "SEED-A mista en summary",
      locale: "en",
      fallback: true,
      machineTranslated: false,
    });
    expect(meta.fallback).toBe(true);
  });

  describe("Accept-Language", () => {
    const al = async (path: string, header: string) =>
      json(await get(path, { headers: { "accept-language": header } }));

    it("picks the first supported tag by q, when ?locale= is absent", async () => {
      expect((await al("cotijuba/places", "pt-BR,en;q=0.5")).meta.locale).toBe(
        "pt-BR",
      );
      expect(
        (await al("cotijuba/places", "es,pt;q=0.8,en;q=0.1")).meta.locale,
      ).toBe("pt-BR");
      expect(
        (await al("cotijuba/places/praia", "en;q=0.2,pt-BR;q=0.9")).meta.locale,
      ).toBe("pt-BR");
      expect((await al("serra/places", "pt-BR;q=0,en;q=0.1")).meta.locale).toBe(
        "en",
      );
    });

    it("?locale= wins over the header", async () => {
      const res = await get("cotijuba/places?locale=en", {
        headers: { "accept-language": "pt-BR" },
      });
      expect((await json(res)).meta.locale).toBe("en");
    });

    it("an unsupported or junk header falls back to the default, never an error", async () => {
      for (const h of [
        "fr",
        "*",
        "xx;;q=",
        ";q=1,,",
        "x".repeat(2000),
        "pt-BR;q=abc",
      ]) {
        const res = await get("cotijuba/places", {
          headers: { "accept-language": h },
        });
        expect(res.status, h.slice(0, 20)).toBe(200);
        expect((await json(res)).meta.locale).toBe("en");
      }
    });

    it("varies on Accept-Language for the place routes only", async () => {
      for (const p of ["cotijuba/places", "cotijuba/places/praia"]) {
        expect((await get(p)).headers.get("vary")).toMatch(/accept-language/i);
      }
      expect((await get("cotijuba")).headers.get("vary") ?? "").not.toMatch(
        /accept-language/i,
      );
      const meta = await w.get("/v1/meta/build");
      expect(meta.headers.get("vary") ?? "").not.toMatch(/accept-language/i);
    });
  });

  it("malformed locale input is bad_request; only a well-formed unsupported one is unsupported_locale", async () => {
    for (const q of [
      "locale=",
      "locale=en&locale=pt-BR",
      "locale=%20",
      "locale=en_US!",
      "locale=" + "a".repeat(40),
    ]) {
      await expectError(await get("cotijuba/places?" + q), 400, "bad_request");
      await expectError(
        await get("cotijuba/places/praia?" + q),
        400,
        "bad_request",
      );
    }
    for (const q of ["locale=xx", "locale=es", "locale=EN", "locale=pt-PT"]) {
      await expectError(
        await get("cotijuba/places?" + q),
        400,
        "unsupported_locale",
      );
    }
  });

  it("drops a row that violates the response contract, logging a fixed category", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const list = await json(await get("cotijuba/places?limit=100"));
    expect(list.data.map((p: { slug: string }) => p.slug)).not.toContain(
      "ruim",
    );
    await expectError(await get("cotijuba/places/ruim"), 404, "not_found");
    await expectError(await get("vazio"), 404, "not_found");
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).toContain("contract_violation");
    expect(logged).not.toMatch(/http:\/\/%|http:\/\/a(?: |%20|\+)b|ruim|vazio/);
    spy.mockRestore();
  });
});

describe("07-4a senior round", () => {
  const VALID = JSON.stringify({
    en: { name: "n", summary: "s", machineTranslated: false },
  });
  const insert = (
    id: string,
    slug: string,
    checkedAt: number,
    content = "{}",
  ) =>
    w.stand
      .prepare(
        "INSERT INTO places (id, destination_id, slug, category_id, lat, lng, content, source, source_url, checked_at, license, status) VALUES (?, 'd-a', ?, 'beach', 0, 0, ?, 's', 'https://x.invalid', ?, 'CC0', 'published')",
      )
      .bind(id, slug, content, checkedAt)
      .run();

  it("limit=1 still finds the first eligible row behind many ineligible ones", async () => {
    for (let i = 0; i < 25; i++) {
      await insert("px-" + i, "a" + String(i).padStart(2, "0"), 1);
    }
    const res = await w.get("/v1/destinations/cotijuba/places?limit=1");
    expect(res.status).toBe(200);
    const slugs = ((await res.json()) as { data: { slug: string }[] }).data.map(
      (p) => p.slug,
    );
    expect(slugs).toEqual(["cafe"]);
  });

  it("a timestamp outside the Date range drops that row, not the list", async () => {
    await insert("px-far", "far", 9e15, VALID);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await w.get("/v1/destinations/cotijuba/places?limit=100");
    expect(res.status).toBe(200);
    const slugs = ((await res.json()) as { data: { slug: string }[] }).data.map(
      (p) => p.slug,
    );
    expect(slugs).toEqual(["cafe", "fonte", "mista", "praia"]);
    const one = await w.get("/v1/destinations/cotijuba/places/far");
    expect(one.status).toBe(404);
    spy.mockRestore();
  });
});
