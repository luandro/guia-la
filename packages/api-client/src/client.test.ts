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
