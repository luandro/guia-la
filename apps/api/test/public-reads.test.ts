import {
  destinationResponseSchema,
  errorEnvelopeSchema,
  placeListResponseSchema,
  placeResponseSchema,
} from "@guia-la/contracts";
import { beforeEach, describe, expect, it } from "vitest";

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
      defaultLocale: "en",
      locales: ["en", "pt-BR"],
      timeZone: "America/Belem",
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
    expect(body.data.map((p) => p.slug)).toEqual(["cafe", "fonte", "praia"]);
    const praia = body.data[2]!;
    expect(praia).toMatchObject({
      id: IDS.a.place,
      categoryId: "beach",
      location: { lat: -1.2, lng: -48.6 },
      source: "seed-A",
      license: "CC-BY-4.0",
      checkedAt: "2026-11-01T00:00:00.000Z",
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
    expect((await list("?limit=100")).data).toHaveLength(3);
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
    expect(en.headers.get("vary") ?? "").not.toMatch(/accept-language/i);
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
