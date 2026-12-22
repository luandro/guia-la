import { seedRows } from "@guia-la/db/test-support";
import {
  errorEnvelopeSchema,
  localServiceListResponseSchema,
  localServiceResponseSchema,
} from "@guia-la/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { IDS, SERVICE, world } from "./seed.test-helper";
import type { World } from "./seed.test-helper";

// 08-5: the local services directory. Synthetic rows only: every phone is a
// reserved-looking fake and every string carries SEED-A or SEED-B.

let w: World;

const CHECKED = new Date("2026-11-01T00:00:00.000Z");
const prov = (t: "A" | "B", status: "draft" | "published" = "published") => ({
  source: "seed-" + t,
  sourceUrl: "https://example.invalid/" + t,
  checkedAt: CHECKED,
  license: "CC-BY-4.0",
  status,
});
const entry = (text: string, machineTranslated = false) => ({
  name: text,
  summary: text + " summary",
  machineTranslated,
});

type ServiceSeed = Parameters<typeof seedRows<"localServices">>[3][number];
const service = (
  id: string,
  slug: string,
  t: "A" | "B",
  placeId: string,
  over: Partial<ServiceSeed> = {},
): ServiceSeed => ({
  id,
  slug,
  placeId,
  content: { en: entry(`SEED-${t} ${slug} en`) },
  contactPhone: "+55 91 90000-0001",
  contactEmail: null,
  contactConsent: true,
  publishContact: true,
  ...prov(t),
  ...over,
});

beforeEach(async () => {
  w = await world();
  await seedRows(w.stand, w.a, "categories", [
    {
      id: "moto-taxi",
      label: { en: { text: "SEED-A moto-taxi", machineTranslated: false } },
    },
  ]);
  await seedRows(w.stand, w.a, "places", [
    {
      id: "pa-ponto",
      slug: "ponto",
      categoryId: "moto-taxi",
      lat: 0,
      lng: 0,
      content: { en: entry("SEED-A ponto en") },
      ...prov("A", "draft"),
    },
  ]);
  await seedRows(w.stand, w.a, "localServices", [
    service("sa-joao", "joao", "A", "pa-ponto", {
      content: {
        en: entry("SEED-A joao en"),
        "pt-BR": entry("SEED-A joao pt", true),
      },
    }),
    // Consented but the editor did not publish the contact.
    service("sa-maria", "maria", "A", "pa-ponto", { publishContact: false }),
    // No consent at all: the contact must never leave the API.
    service("sa-ana", "ana", "A", "pa-ponto", {
      contactConsent: false,
      publishContact: false,
    }),
    // A service with no contact recorded.
    service("sa-sem", "sem-contato", "A", "pa-ponto", { contactPhone: null }),
    // Linked to a beach place: another category.
    service("sa-barco", "barqueiro", "A", IDS.a.place),
    service("sa-draft", "rascunho", "A", "pa-ponto", prov("A", "draft")),
    // A phone the contract refuses (letters): the row is dropped, not served.
    service("sa-ruim", "ruim", "A", "pa-ponto", { contactPhone: "call me" }),
    // Published without default-locale text: never servable.
    service("sa-orfa", "orfa", "A", "pa-ponto", {
      content: { "pt-BR": entry("SEED-A orfa pt") },
    }),
  ]);
  await seedRows(w.stand, w.b, "localServices", [
    service("sb-joao", "joao", "B", IDS.b.place, {
      content: { "pt-BR": entry("SEED-B joao pt") },
    }),
  ]);
});

async function expectError(res: Response, status: number, code: string) {
  const text = await res.text();
  expect(res.status, text).toBe(status);
  const body = errorEnvelopeSchema.parse(JSON.parse(text));
  expect(body.error.code).toBe(code);
}

describe("GET /v1/destinations/:slug/services", () => {
  it("lists published, servable services in slug order, contract-valid and public-short", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await w.get("/v1/destinations/cotijuba/services");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    const body = localServiceListResponseSchema.parse(await res.json());
    expect(body.data.map((s) => s.slug)).toEqual([
      "ana",
      "barqueiro",
      "joao",
      "maria",
      "mototaxi",
      "sem-contato",
    ]);
    expect(JSON.stringify(body)).not.toContain("SEED-B");
    expect(JSON.stringify(body)).not.toMatch(/consent|publish_contact/i);
    // The contract failure is logged with a category and no values.
    expect(error).toHaveBeenCalledWith("response row dropped", {
      category: "contract_violation",
      kind: "local_service",
    });
    error.mockRestore();
  });

  it("serves a contact only when consented and published by an editor", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await w.get("/v1/destinations/cotijuba/services");
    const body = localServiceListResponseSchema.parse(await res.json());
    const by = Object.fromEntries(body.data.map((s) => [s.slug, s]));
    expect(by.joao?.contact).toEqual({
      phone: "+55 91 90000-0001",
      email: null,
    });
    expect(by.maria?.contact).toBeNull();
    expect(by.ana?.contact).toBeNull();
    expect(by["sem-contato"]?.contact).toBeNull();
    expect(by.joao).toMatchObject({
      category_id: "moto-taxi",
      source: "seed-A",
      source_url: "https://example.invalid/A",
      checked_at: CHECKED.toISOString(),
      license: "CC-BY-4.0",
    });
  });

  it("filters by the linked place's category and honours ?limit=", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const moto = localServiceListResponseSchema.parse(
      await (
        await w.get("/v1/destinations/cotijuba/services?category=moto-taxi")
      ).json(),
    );
    expect(moto.data.map((s) => s.slug)).toEqual([
      "ana",
      "joao",
      "maria",
      "sem-contato",
    ]);
    expect(moto.data.every((s) => s.category_id === "moto-taxi")).toBe(true);
    const one = localServiceListResponseSchema.parse(
      await (await w.get("/v1/destinations/cotijuba/services?limit=1")).json(),
    );
    expect(one.data.map((s) => s.slug)).toEqual(["ana"]);
    const none = localServiceListResponseSchema.parse(
      await (
        await w.get("/v1/destinations/cotijuba/services?category=restaurant")
      ).json(),
    );
    expect(none.data).toEqual([]);
  });

  it("localizes with a visible fallback and keeps destinations apart", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const pt = localServiceListResponseSchema.parse(
      await (
        await w.get("/v1/destinations/cotijuba/services?locale=pt-BR")
      ).json(),
    );
    expect(pt.meta.locale).toBe("pt-BR");
    expect(pt.meta.fallback).toBe(true);
    const joao = pt.data.find((s) => s.slug === "joao");
    expect(joao?.name).toEqual({
      value: "SEED-A joao pt",
      locale: "pt-BR",
      fallback: false,
      machineTranslated: true,
    });
    const b = localServiceListResponseSchema.parse(
      await (await w.get("/v1/destinations/serra/services")).json(),
    );
    expect(b.data.map((s) => s.id)).toEqual(["sb-joao", SERVICE.b]);
    expect(JSON.stringify(b)).not.toContain("SEED-A");
  });

  it("reads the linked places' categories within one invocation's query budget", async () => {
    // Codex review on #159: one place read per service would spend a D1
    // query per row. 80 services, each linked to its own place, must still
    // list in one request under the 50-query budget.
    const many = Array.from({ length: 80 }, (_, n) =>
      String(n).padStart(2, "0"),
    );
    await seedRows(
      w.stand,
      w.a,
      "places",
      many.map((n) => ({
        id: "pa-many-" + n,
        slug: "many-" + n,
        categoryId: "moto-taxi",
        lat: 0,
        lng: 0,
        content: { en: entry("SEED-A many " + n) },
        ...prov("A", "draft"),
      })),
    );
    await seedRows(
      w.stand,
      w.a,
      "localServices",
      many.map((n) =>
        service("sa-many-" + n, "z-many-" + n, "A", "pa-many-" + n),
      ),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await w.get("/v1/destinations/cotijuba/services?limit=100");
    const text = await res.text();
    expect(res.status, text).toBe(200);
    const body = localServiceListResponseSchema.parse(JSON.parse(text));
    expect(body.data.filter((s) => s.slug.startsWith("z-many-"))).toHaveLength(
      80,
    );
  });

  it("refuses bad input with the error envelope", async () => {
    await expectError(
      await w.get("/v1/destinations/nowhere/services"),
      404,
      "not_found",
    );
    await expectError(
      await w.get("/v1/destinations/cotijuba/services?limit=0"),
      400,
      "bad_request",
    );
    await expectError(
      await w.get("/v1/destinations/cotijuba/services?x=1"),
      400,
      "bad_request",
    );
    await expectError(
      await w.get("/v1/destinations/cotijuba/services?locale=fr"),
      400,
      "unsupported_locale",
    );
  });
});

describe("GET /v1/destinations/:slug/services/:serviceSlug", () => {
  it("returns one published service", async () => {
    const res = await w.get("/v1/destinations/cotijuba/services/joao");
    expect(res.status).toBe(200);
    const body = localServiceResponseSchema.parse(await res.json());
    expect(body.data.id).toBe("sa-joao");
    expect(body.meta.destination).toBe("cotijuba");
  });

  it("is 404 for a draft, an unservable row, another destination's slug and an unknown one", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const slug of ["rascunho", "orfa", "ruim", "nada"]) {
      await expectError(
        await w.get("/v1/destinations/cotijuba/services/" + slug),
        404,
        "not_found",
      );
    }
    const b = localServiceResponseSchema.parse(
      await (await w.get("/v1/destinations/serra/services/joao")).json(),
    );
    expect(b.data.id).toBe("sb-joao");
  });

  it("is 400 for a malformed slug", async () => {
    await expectError(
      await w.get("/v1/destinations/cotijuba/services/Bad_Slug"),
      400,
      "bad_request",
    );
  });
});
