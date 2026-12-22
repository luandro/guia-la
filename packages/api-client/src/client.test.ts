// Runtime guard (07-4d): the client reads the body once, validates failures
// against the error envelope, validates successes against the operation's
// response schema, preserves the HTTP status and never lets a fetch rejection
// escape as a throw.
import { describe, expect, it } from "vitest";

import { buildResponseSchema, errorEnvelopeSchema } from "@guia-la/contracts";

import { createClient } from "./client";
import type { ApiResult, FetchLike } from "./client";

const META = {
  destination: null,
  locale: "en",
  fallback: false,
  generated_at: "2026-12-07T00:00:00.000Z",
  source: "build",
  valid_until: null,
  cache: "public-short",
} as const;

const BUILD = {
  commit: "abc123",
  builtAt: "2026-12-07T00:00:00.000Z",
  migrationHash: "hash-1",
} as const;

const ERROR = {
  code: "not_found",
  reason: "not_found",
  message: "no destination",
  requestId: "req-1",
} as const;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function text(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html" },
  });
}

function client(fetch: FetchLike) {
  return createClient({ baseUrl: "https://api.example.invalid", fetch });
}

function expectFailure<T>(result: ApiResult<T>) {
  if (result.ok) throw new Error("expected a failure result");
  return result;
}

/** Reads the inner error without depending on the envelope type of the day. */
function errorOf(result: { error: unknown }) {
  return result.error as { code?: string; message?: string };
}

describe("client result handling", () => {
  it("normalizes a base URL with a long slash run mid-string in linear time", async () => {
    // A slash run NOT at the end defeats /\/+$/: it rescans from every slash
    // (quadratic), so 100k slashes take seconds. Linear code takes ~ms.
    const base = "https://api.example.invalid/" + "/".repeat(100_000) + "x";
    let seen = "";
    const started = performance.now();
    const client = createClient({
      baseUrl: base,
      fetch: async (url) => {
        seen = String(url);
        return json({ data: BUILD, meta: META });
      },
    });
    const elapsed = performance.now() - started;
    await client.getMetaBuild();
    expect(seen.startsWith(base)).toBe(true);
    expect(elapsed).toBeLessThan(1000);
  });

  it("strips every trailing slash from the base URL, however many", async () => {
    let seen = "";
    const result = await createClient({
      baseUrl: "https://api.example.invalid" + "/".repeat(50_000),
      fetch: async (url) => {
        seen = String(url);
        return json({ data: BUILD, meta: META });
      },
    }).getMetaBuild();
    expect(result.ok).toBe(true);
    expect(seen.startsWith("https://api.example.invalid/")).toBe(true);
    expect(seen.startsWith("https://api.example.invalid//")).toBe(false);
  });

  it("returns validated data and meta on success", async () => {
    const result = await client(async () =>
      json({ data: BUILD, meta: META }),
    ).getMetaBuild();
    expect(result).toEqual({ ok: true, data: BUILD, meta: META });
    expect(
      buildResponseSchema.safeParse({ data: BUILD, meta: META }).success,
    ).toBe(true);
  });

  it("keeps a validated error envelope's inner error and the HTTP status", async () => {
    const result = await client(async () =>
      json({ error: ERROR }, 404),
    ).getDestination({ slug: "nowhere" });
    expect(result).toEqual({ ok: false, status: 404, error: ERROR });
    expect(errorEnvelopeSchema.safeParse({ error: ERROR }).success).toBe(true);
  });

  it("synthesizes internal_error for a non-JSON error body and keeps the status", async () => {
    const result = expectFailure(
      await client(async () =>
        text("<html>Bad Gateway</html>", 502),
      ).getMetaBuild(),
    );
    expect(result.status).toBe(502);
    expect(errorOf(result)).toMatchObject({
      code: "internal_error",
      message: "invalid response body",
    });
    expect(
      errorEnvelopeSchema.safeParse({ error: errorOf(result) }).success,
    ).toBe(true);
  });

  it("synthesizes internal_error for an empty 204 body", async () => {
    const result = expectFailure(
      await client(
        async () => new Response(null, { status: 204 }),
      ).getMetaBuild(),
    );
    expect(result.status).toBe(204);
    expect(errorOf(result).code).toBe("internal_error");
  });

  it("synthesizes internal_error for an error body outside the envelope", async () => {
    const result = expectFailure(
      await client(async () =>
        json({ message: "unexpected" }, 500),
      ).getMetaBuild(),
    );
    expect(result.status).toBe(500);
    expect(errorOf(result)).toMatchObject({
      code: "internal_error",
      message: "invalid response body",
    });
  });

  it("never types an unvalidated success body as data", async () => {
    const notJson = expectFailure(
      await client(async () => text("not json", 200)).getMetaBuild(),
    );
    expect(notJson.status).toBe(200);
    expect(errorOf(notJson).message).toBe("invalid response body");

    const wrongShape = expectFailure(
      await client(async () =>
        json({ data: {}, meta: {} }, 200),
      ).getMetaBuild(),
    );
    expect(wrongShape.status).toBe(200);
    expect(errorOf(wrongShape).code).toBe("internal_error");
  });

  it("turns a fetch rejection into status 0 with a synthesized internal_error", async () => {
    const result = expectFailure(
      await client(async () => {
        throw new TypeError("network down");
      }).getMetaBuild(),
    );
    expect(result.status).toBe(0);
    expect(errorOf(result)).toMatchObject({
      code: "internal_error",
      message: "network error",
    });
  });

  it("throws a TypeError for empty or dot path parameters and never calls fetch", async () => {
    for (const slug of ["", ".", ".."]) {
      let called = false;
      const api = client(async () => {
        called = true;
        return json({ data: BUILD, meta: META });
      });
      await expect(api.getDestination({ slug }), slug).rejects.toBeInstanceOf(
        TypeError,
      );
      expect(called, slug).toBe(false);
    }
  });

  it("encodes a path parameter so it cannot change the route", async () => {
    let url = "";
    const api = client(async (input) => {
      url = input;
      return json({ data: BUILD, meta: META });
    });
    await api.getDestination({ slug: "a/b c" });
    expect(url).toBe("https://api.example.invalid/v1/destinations/a%2Fb%20c");
  });

  it("sends the admin whoami request with the encoded slug and returns the principal", async () => {
    const principal = {
      email: "editor@example.org",
      role: "editor",
      destination_slug: "cotijuba",
    } as const;
    const meta = {
      ...META,
      destination: "cotijuba",
      cache: "private-no-store",
    } as const;
    let url = "";
    const api = client(async (input) => {
      url = input;
      return json({ data: principal, meta });
    });
    // Looked up by name: until the method exists this fails an assertion.
    const method = (api as unknown as Record<string, unknown>).getAdminWhoami;
    expect(method, "client.getAdminWhoami").toBeTypeOf("function");
    const result = await (
      method as (params: { slug: string }) => Promise<ApiResult<unknown>>
    )({ slug: "a/b" });
    expect(url).toBe(
      "https://api.example.invalid/v1/admin/destinations/a%2Fb/whoami",
    );
    expect(result).toEqual({ ok: true, data: principal, meta });
  });
});

const PLACE = {
  id: "6f1c9d2e-3b4a-4c5d-8e9f-0a1b2c3d4e5f",
  slug: "praia-do-sol",
  category_id: "beach",
  lat: -1.2,
  lng: -48.6,
  content: {
    en: { name: "Praia do Sol", summary: "A beach.", machineTranslated: false },
  },
  source: "synthetic",
  source_url: "https://example.invalid/praia-do-sol",
  checked_at: "2026-11-01T00:00:00.000Z",
  license: "CC-BY-4.0",
  status: "draft",
  version: 1,
} as const;
const CREATE = {
  slug: PLACE.slug,
  category_id: PLACE.category_id,
  lat: PLACE.lat,
  lng: PLACE.lng,
  content: PLACE.content,
  source: PLACE.source,
  source_url: PLACE.source_url,
  checked_at: PLACE.checked_at,
  license: PLACE.license,
} as const;
const ADMIN_META = {
  ...META,
  destination: "cotijuba",
  cache: "private-no-store",
} as const;
const CONFLICT = {
  code: "conflict",
  reason: "conflict",
  message: "m",
  requestId: "req-2",
} as const;

/** The client's method `name`: until it exists this fails an assertion. */
function method(
  api: ReturnType<typeof client>,
  name: string,
): (...args: unknown[]) => Promise<ApiResult<unknown>> {
  const found = (api as unknown as Record<string, unknown>)[name];
  expect(found, `client.${name}`).toBeTypeOf("function");
  return found as (...args: unknown[]) => Promise<ApiResult<unknown>>;
}

describe("admin place writes (07-6a)", () => {
  it("sends a create as JSON with POST and returns the created place", async () => {
    let url = "";
    let init: RequestInit | undefined;
    const api = client(async (input, requestInit) => {
      url = input;
      init = requestInit;
      return json({ data: PLACE, meta: ADMIN_META }, 201);
    });
    const result = await method(api, "createAdminPlace")(
      { slug: "cotijuba" },
      CREATE,
    );
    expect(url).toBe(
      "https://api.example.invalid/v1/admin/destinations/cotijuba/places",
    );
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe(JSON.stringify(CREATE));
    const headers = init?.headers as Record<string, string>;
    expect(headers["content-type"]).toBe("application/json");
    expect(headers.accept).toBe("application/json");
    expect(result).toEqual({ ok: true, data: PLACE, meta: ADMIN_META });
  });

  it("sends a patch as JSON with PATCH, the place id encoded in the path", async () => {
    let url = "";
    let init: RequestInit | undefined;
    const api = client(async (input, requestInit) => {
      url = input;
      init = requestInit;
      return json({ data: { ...PLACE, lat: 5, version: 2 }, meta: ADMIN_META });
    });
    const result = await method(api, "updateAdminPlace")(
      { slug: "a/b", placeId: PLACE.id },
      { version: 1, lat: 5 },
    );
    expect(url).toBe(
      "https://api.example.invalid/v1/admin/destinations/a%2Fb/places/" +
        PLACE.id,
    );
    expect(init?.method).toBe("PATCH");
    expect(init?.body).toBe(JSON.stringify({ version: 1, lat: 5 }));
    expect((init?.headers as Record<string, string>)["content-type"]).toBe(
      "application/json",
    );
    expect(result).toMatchObject({ ok: true, data: { lat: 5, version: 2 } });
  });

  it("sends no body and no content-type on the admin reads", async () => {
    const sent: RequestInit[] = [];
    const api = client(async (input, requestInit) => {
      sent.push(requestInit as RequestInit);
      // The list answers a page of places; the detail one place.
      return json({
        data: input.endsWith("/places") ? [PLACE] : PLACE,
        meta: ADMIN_META,
        // Only a page carries the cursor of the page that follows.
        ...(input.endsWith("/places") ? { next_cursor: null } : {}),
      });
    });
    const listed = await method(api, "listAdminPlaces")({ slug: "cotijuba" });
    expect(listed).toEqual({
      ok: true,
      data: [PLACE],
      meta: ADMIN_META,
      next_cursor: null,
    });
    const read = await method(
      api,
      "getAdminPlace",
    )({
      slug: "cotijuba",
      placeId: PLACE.id,
    });
    expect(read).toEqual({ ok: true, data: PLACE, meta: ADMIN_META });
    expect(sent.map((s) => s.method)).toEqual(["GET", "GET"]);
    for (const [index, s] of sent.entries()) {
      expect(s.body, String(index)).toBeUndefined();
      expect(
        Object.keys(s.headers as object).map((h) => h.toLowerCase()),
        String(index),
      ).toEqual(["accept"]);
    }
  });

  it("follows the pages of the admin draft list: sends the cursor back and hands next_cursor to the caller", async () => {
    const urls: string[] = [];
    const LAST = { ...PLACE, id: "6f1c9d2e-3b4a-4c5d-8e9f-0a1b2c3d4e60" };
    const pages = [
      { data: [PLACE], meta: ADMIN_META, next_cursor: "cGFnZS0y" },
      { data: [LAST], meta: ADMIN_META, next_cursor: null },
    ];
    const api = client(async (input) => {
      urls.push(input);
      return json(pages[urls.length - 1]);
    });
    const list = method(api, "listAdminPlaces");
    const first = await list({ slug: "cotijuba" }, { limit: "1" });
    expect(first).toEqual({
      ok: true,
      data: [PLACE],
      meta: ADMIN_META,
      next_cursor: "cGFnZS0y",
    });
    // Read loosely: the result type gains the cursor with the contract.
    const next = (first as { next_cursor?: unknown }).next_cursor;
    expect(next, "the cursor of the next page").toBe("cGFnZS0y");
    const second = await list(
      { slug: "cotijuba" },
      { limit: "1", cursor: String(next) },
    );
    expect(urls).toEqual([
      "https://api.example.invalid/v1/admin/destinations/cotijuba/places?limit=1",
      "https://api.example.invalid/v1/admin/destinations/cotijuba/places?limit=1&cursor=cGFnZS0y",
    ]);
    expect(second).toEqual({
      ok: true,
      data: [LAST],
      meta: ADMIN_META,
      next_cursor: null,
    });
  });

  it("returns a conflict with its status and the error envelope's inner error", async () => {
    const api = client(async () => json({ error: CONFLICT }, 409));
    const result = expectFailure(
      await method(api, "createAdminPlace")({ slug: "cotijuba" }, CREATE),
    );
    expect(result.status).toBe(409);
    expect(result.error).toEqual(CONFLICT);
  });
});

describe("next boats provenance (08-3a)", () => {
  const departure = {
    schedule_id: "s-1",
    route_from: "Pier",
    route_to: "Island",
    operator: "Op",
    departs_at: "2026-12-07T10:30:00.000Z",
    local_date: "2026-12-07",
    local_time: "07:30",
    day: "tomorrow",
  } as const;
  const data = (departures: object[]) => ({
    data_available: true,
    timezone: "America/Belem",
    local_date: "2026-12-06",
    departures,
    next_service_date: null,
  });
  const meta = { ...META, destination: "cotijuba", source: "d1" };

  it("sends provenance=1 and keeps each departure's provenance", async () => {
    let url = "";
    const withProvenance = {
      ...departure,
      source: "Synthetic operator timetable",
      source_url: "https://example.invalid/timetable",
      checked_at: "2026-11-01T00:00:00.000Z",
      license: "CC-BY-4.0",
    };
    const result = await client(async (input) => {
      url = String(input);
      return json({ data: data([withProvenance]), meta });
    }).getNextBoats({ slug: "cotijuba" }, { provenance: "1" });
    expect(url).toContain("/v1/destinations/cotijuba/boats/next?provenance=1");
    if (!result.ok) throw new Error("expected success");
    expect(result.data.departures[0]).toEqual(withProvenance);
  });

  it("still accepts the default shape without provenance", async () => {
    const result = await client(async () =>
      json({ data: data([departure]), meta }),
    ).getNextBoats({ slug: "cotijuba" });
    expect(result.ok).toBe(true);
  });

  it("rejects a departure with partial provenance", async () => {
    const result = await client(async () =>
      json({ data: data([{ ...departure, source: "only this" }]), meta }),
    ).getNextBoats({ slug: "cotijuba" }, { provenance: "1" });
    expect(result.ok).toBe(false);
  });
});
