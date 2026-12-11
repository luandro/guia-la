import { afterEach, describe, expect, it, vi } from "vitest";

import { resetJwksCache } from "../../src/auth/jwks";
import worker from "../../src/index";
import { placeBody } from "../admin/places.test-helper";
import { EDITORS, world } from "../seed.test-helper";
import {
  AUDIENCE,
  BINDINGS,
  CERTS_URL,
  ISSUER,
  accessKeys,
} from "./keys.test-helper";
import {
  TOKEN,
  UNAUTHORIZED,
  WHOAMI,
  fingerprint,
  tokenNow,
} from "./route.test-helper";

/** What the Worker entry accepts: the D1 binding and the two Access bindings. */
type EntryEnv = Parameters<typeof worker.fetch>[1];

const ctx = { waitUntil() {}, passThroughOnException() {} } as never;

// The entry's clock is Date.now, not the injected FIXED_NOW: its tokens are
// minted for the real clock.

const call = (path: string, bindings: EntryEnv, init: RequestInit = {}) =>
  worker.fetch(new Request("https://x.test" + path, init), bindings, ctx);

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
  });

/** Replaces the global fetch; proves it is in place before a request is made. */
function stubFetch(impl: typeof fetch): string[] {
  const urls: string[] = [];
  const fake: typeof fetch = async (input, init) => {
    urls.push(String(input));
    return impl(input, init);
  };
  vi.stubGlobal("fetch", fake);
  // The premise of these tests: nothing can leave the process.
  expect(globalThis.fetch).toBe(fake);
  return urls;
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetJwksCache();
});

describe("Worker entry", () => {
  it("serves public routes and refuses every admin route without both Access bindings", async () => {
    const w = await world();
    const token = await tokenNow(EDITORS.a);
    const sets: EntryEnv[] = [
      { DB: w.stand },
      { DB: w.stand, ACCESS_AUD: AUDIENCE },
      { DB: w.stand, ACCESS_TEAM_DOMAIN: ISSUER },
      {
        DB: w.stand,
        ACCESS_TEAM_DOMAIN: "guia-la-tests",
        ACCESS_AUD: AUDIENCE,
      },
      {
        DB: w.stand,
        ACCESS_TEAM_DOMAIN: ISSUER + "/",
        ACCESS_AUD: AUDIENCE,
      },
      { DB: w.stand, ACCESS_TEAM_DOMAIN: ISSUER, ACCESS_AUD: "too-short" },
      { DB: w.stand, ACCESS_TEAM_DOMAIN: ISSUER, ACCESS_AUD: 42 },
    ];
    for (const bindings of sets) {
      w.stand.resetInvocation();
      expect((await call("/v1/meta/build", bindings)).status).toBe(200);
      for (const path of [WHOAMI, "/v1/admin/x"]) {
        w.stand.resetInvocation();
        expect((await call(path, bindings)).status, path).toBe(401);
        w.stand.resetInvocation();
        const res = await call(path, bindings, {
          headers: { [TOKEN]: token },
        });
        expect(res.status, `${path} with a token`).toBe(401);
      }
    }
  });

  it("verifies the token against the team's certs endpoint, read with the global fetch", async () => {
    const w = await world();
    const ring = await accessKeys();
    const urls = stubFetch(async () => json(ring.jwks()));
    const bindings: EntryEnv = { DB: w.stand, ...BINDINGS };
    w.stand.resetInvocation();
    const res = await call(WHOAMI, bindings, {
      headers: { [TOKEN]: await tokenNow(EDITORS.a) },
    });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { data: unknown }).data).toEqual({
      email: EDITORS.a,
      role: "editor",
      destination_slug: "cotijuba",
    });
    expect(urls).toEqual([CERTS_URL]);
    // The keyset is cached per certs URL: the next invocation does not refetch.
    w.stand.resetInvocation();
    const again = await call(WHOAMI, bindings, {
      headers: { [TOKEN]: await tokenNow(EDITORS.b) },
    });
    expect(again.status).toBe(403);
    expect(urls).toEqual([CERTS_URL]);
  });

  it("never contacts the certs endpoint without a token", async () => {
    const w = await world();
    const urls = stubFetch(async () => {
      throw new Error("injected: the certs endpoint must not be contacted");
    });
    const bindings: EntryEnv = { DB: w.stand, ...BINDINGS };
    w.stand.resetInvocation();
    const res = await call(WHOAMI, bindings);
    expect(res.status).toBe(401);
    expect(urls).toEqual([]);
  });

  it("hands the keyset refresh to the Worker's waitUntil, so the fetch outlives the request", async () => {
    const w = await world();
    const ring = await accessKeys();
    stubFetch(async () => json(ring.jwks()));
    const kept: Promise<unknown>[] = [];
    const ctx = {
      waitUntil(promise: Promise<unknown>) {
        kept.push(promise);
      },
      passThroughOnException() {},
      props: {},
    };
    const bindings: EntryEnv = { DB: w.stand, ...BINDINGS };
    const res = await worker.fetch(
      new Request("https://x.test" + WHOAMI, {
        headers: { [TOKEN]: await tokenNow(EDITORS.a) },
      }),
      bindings,
      ctx,
    );
    expect(res.status).toBe(200);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toBeInstanceOf(Promise);
  });

  it("is 401, like any other refusal, when the certs endpoint cannot be read", async () => {
    const w = await world();
    stubFetch(async () => Promise.reject(new TypeError("injected: down")));
    const bindings: EntryEnv = { DB: w.stand, ...BINDINGS };
    w.stand.resetInvocation();
    const res = await call(WHOAMI, bindings, {
      headers: { [TOKEN]: await tokenNow(EDITORS.a) },
    });
    expect(res.status).toBe(401);
    expect((await fingerprint(res)).body).toBe(UNAUTHORIZED);
  });
});

describe("the plan flag at the entry", () => {
  const PLACES = "/v1/admin/destinations/cotijuba/places";

  /** The key the rate limit must use: a hash, never the email or the IP. */
  async function editorKey(email: string): Promise<string> {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(email),
    );
    const hex = [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    return "editor:" + hex;
  }

  /** A refusing RATE_LIMITER that records what it was asked. */
  function refusing() {
    const keys: string[] = [];
    return {
      keys,
      limit: async ({ key }: { key: string }) => {
        keys.push(key);
        return { success: false };
      },
    };
  }

  /** An admin place write, as the Worker entry sees it. */
  async function write(
    w: Awaited<ReturnType<typeof world>>,
    bindings: EntryEnv,
  ) {
    w.stand.resetInvocation();
    return call(PLACES, bindings, {
      method: "POST",
      body: JSON.stringify(placeBody()),
      headers: {
        [TOKEN]: await tokenNow(EDITORS.a),
        "content-type": "application/json",
        "cf-connecting-ip": "203.0.113.7",
      },
    });
  }

  it("an unknown CF_PLAN never rate limits, even with a refusing binding", async () => {
    const w = await world();
    const ring = await accessKeys();
    stubFetch(async () => json(ring.jwks()));
    const limiter = refusing();
    const res = await write(w, {
      DB: w.stand,
      ...BINDINGS,
      CF_PLAN: "enterprise",
      RATE_LIMITER: limiter,
    });
    expect(res.status).toBe(201);
    expect(limiter.keys).toEqual([]);
  });

  it("paid with a refusing binding answers 429 for an authenticated editor", async () => {
    const w = await world();
    const ring = await accessKeys();
    stubFetch(async () => json(ring.jwks()));
    const limiter = refusing();
    const res = await write(w, {
      DB: w.stand,
      ...BINDINGS,
      CF_PLAN: "paid",
      RATE_LIMITER: limiter,
    });
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      "rate_limited",
    );
    expect(limiter.keys).toEqual([await editorKey(EDITORS.a)]);
    expect(limiter.keys[0]).not.toContain(EDITORS.a);
    expect(limiter.keys[0]).not.toContain("203.0.113.7");
  });

  it("paid without a binding never rate limits", async () => {
    const w = await world();
    const ring = await accessKeys();
    stubFetch(async () => json(ring.jwks()));
    const res = await write(w, {
      DB: w.stand,
      ...BINDINGS,
      CF_PLAN: "paid",
    });
    expect(res.status).toBe(201);
  });
});
