import { createRepositoryContext } from "@guia-la/db";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "../../src/app";
import { KeysUnavailable } from "../../src/auth/jwks";
import type { KeySource } from "../../src/auth/jwks";
import { EDITORS, world } from "../seed.test-helper";
import type { World } from "../seed.test-helper";
import { NOW_S, accessKeys, hs256Token, spkiPem } from "./keys.test-helper";
import type { KeyRing } from "./keys.test-helper";
import {
  FORBIDDEN,
  SERRA_WHOAMI,
  TOKEN,
  UNAUTHORIZED,
  WHOAMI,
  bearing,
  byCategory,
  fingerprint,
  tamper,
  tamperSignature,
  tokenFor,
} from "./route.test-helper";

/** Tokens and requests that must all end in the very same 401. */
const REFUSED: [
  name: string,
  request: (w: World, ring: KeyRing) => Promise<RequestInit>,
][] = [
  ["no token", async () => ({})],
  ["an empty token header", async () => ({ headers: { [TOKEN]: "" } })],
  ["garbage", async () => ({ headers: { [TOKEN]: "not.a.token" } })],
  [
    "a token tampered in its payload",
    async (w) =>
      bearing(
        tamper(w.token(EDITORS.a), (claims) => {
          claims.email = EDITORS.adminA;
        }),
      ),
  ],
  [
    "a token tampered in its signature",
    async (w) => bearing(tamperSignature(await w.token(EDITORS.a))),
  ],
  [
    "a token for another audience",
    async () =>
      bearing(
        tokenFor(EDITORS.a, {
          aud: "anotheraudience0000000000000000000000000000000000",
        }),
      ),
  ],
  [
    "a token from another issuer",
    async () =>
      bearing(tokenFor(EDITORS.a, { iss: "https://another-team.example.com" })),
  ],
  [
    "a token for another team and audience",
    async () =>
      bearing(
        tokenFor(EDITORS.a, {
          iss: "https://another-team.example.com",
          aud: "anotheraudience0000000000000000000000000000000000",
        }),
      ),
  ],
  [
    "an expired token",
    async () => bearing(tokenFor(EDITORS.a, { exp: NOW_S - 61 })),
  ],
  [
    "a token 61 seconds from being valid",
    async () => bearing(tokenFor(EDITORS.a, { nbf: NOW_S + 61 })),
  ],
  [
    "a token without an exp",
    async () => bearing(tokenFor(EDITORS.a, { exp: undefined })),
  ],
  [
    "a token without an email",
    async () => bearing(tokenFor(EDITORS.a, { email: undefined })),
  ],
  [
    "an alg none token",
    async () => bearing(tokenFor(EDITORS.a, {}, { alg: "none" })),
  ],
  [
    "an alg RS512 token",
    async () => bearing(tokenFor(EDITORS.a, {}, { alg: "RS512" })),
  ],
  [
    "an HS256 token keyed with the public key PEM",
    async (_w, ring) => bearing(hs256Token(await spkiPem(ring.keys[0]!))),
  ],
  [
    "an HS256 token keyed with the JWK JSON",
    async (_w, ring) => bearing(hs256Token(JSON.stringify(ring.keys[0]!.jwk))),
  ],
  [
    "a token with no kid",
    async () => bearing(tokenFor(EDITORS.a, {}, { kid: undefined })),
  ],
  [
    "a token with an unknown kid",
    async () => bearing(tokenFor(EDITORS.a, {}, { kid: "key-9" })),
  ],
  [
    "a token naming another key",
    async () => bearing(tokenFor(EDITORS.a, {}, { kid: "key-2" }, "key-1")),
  ],
  [
    "the token in a cookie only",
    async (w) => ({
      headers: { cookie: "CF_Authorization=" + (await w.token(EDITORS.a)) },
    }),
  ],
  [
    "the token in a cookie named like the header",
    async (w) => ({
      headers: { cookie: `${TOKEN}=${await w.token(EDITORS.a)}` },
    }),
  ],
  [
    "the token as a bearer credential",
    async (w) => ({
      headers: { authorization: "Bearer " + (await w.token(EDITORS.a)) },
    }),
  ],
  [
    "the token as a basic password",
    async (w) => ({
      headers: {
        authorization: "Basic " + btoa(`editor:${await w.token(EDITORS.a)}`),
      },
    }),
  ],
  [
    "the token as a bearer credential and in a cookie, never in the header",
    async (w) => ({
      headers: {
        authorization: "Bearer " + (await w.token(EDITORS.a)),
        cookie: "CF_Authorization=" + (await w.token(EDITORS.a)),
      },
    }),
  ],
  [
    "two token headers",
    async (w) => ({
      headers: new Headers([
        [TOKEN, await w.token(EDITORS.a)],
        [TOKEN, await w.token(EDITORS.b)],
      ]),
    }),
  ],
  [
    "an oversized token",
    async (w) => bearing((await w.token(EDITORS.a)) + "a".repeat(9000)),
  ],
  [
    "the token with padding",
    async (w) => bearing((await w.token(EDITORS.a)) + "="),
  ],
];

describe("a request without a valid token", () => {
  it.each(REFUSED)("%s is a 401 that says nothing", async (_name, request) => {
    const w = await world();
    const res = await w.get(WHOAMI, await request(w, await accessKeys()));
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("every 401 body is byte-identical once the request id is normalized", async () => {
    const w = await world();
    const ring = await accessKeys();
    const bodies = new Set<string>();
    const headerSets = new Set<string>();
    const collect = async (res: Response, at: string) => {
      expect(res.status, at).toBe(401);
      const print = await fingerprint(res);
      bodies.add(print.body);
      headerSets.add(print.headers);
    };
    for (const [name, request] of REFUSED) {
      for (const path of [WHOAMI, SERRA_WHOAMI, "/v1/admin/x"]) {
        await collect(
          await w.get(path, await request(w, ring)),
          `${name} ${path}`,
        );
      }
    }
    // The same refusal without a configuration, and with no readable key set.
    const token = await w.token(EDITORS.a);
    const repo = createRepositoryContext({ DB: w.stand });
    const bare = createApp({ repo });
    await collect(
      await bare.request(WHOAMI, { headers: { [TOKEN]: token } }),
      "no config",
    );
    await collect(await bare.request(WHOAMI), "no config, no token");
    const down: KeySource = {
      getKey: () => Promise.reject(new KeysUnavailable()),
    };
    const unreadable = createApp({
      repo,
      auth: { config: w.auth.config, keys: down },
    });
    await collect(
      await unreadable.request(WHOAMI, { headers: { [TOKEN]: token } }),
      "no key set",
    );
    expect(bodies).toEqual(new Set([UNAUTHORIZED]));
    const headers = [...headerSets];
    expect(headerSets.size, headers.join(" / ")).toBe(1);
    expect(headers[0]).toContain("cache-control: no-store");
    expect(headers[0]).toContain(
      "content-type: application/json; charset=UTF-8",
    );
  });

  it("unknown /v1/admin paths are 401 without a token, not a 404", async () => {
    const w = await world();
    const paths = [
      "/v1/admin/x",
      "/v1/admin/destinations",
      "/v1/admin/destinations/cotijuba",
      "/v1/admin/",
    ];
    for (const path of paths) {
      const res = await w.get(path);
      expect(res.status, path).toBe(401);
      expect((await fingerprint(res)).body, path).toBe(UNAUTHORIZED);
    }
    // With a valid token the router answers as it did before.
    const res = await w.get("/v1/admin/x", {
      headers: await bearing(w.token(EDITORS.a)),
    });
    expect(res.status).toBe(404);
  });

  it("without Access configuration every admin request is 401 and public routes still work", async () => {
    const w = await world();
    const token = await w.token(EDITORS.a);
    const app = createApp({ repo: createRepositoryContext({ DB: w.stand }) });
    for (const path of [WHOAMI, SERRA_WHOAMI, "/v1/admin/x", "/v1/admin/"]) {
      expect((await app.request(path)).status, path).toBe(401);
      expect(
        (await app.request(path, { headers: { [TOKEN]: token } })).status,
        `${path} with a token`,
      ).toBe(401);
    }
    // A token header on a public route changes nothing but the cache class.
    const publicWithToken = await app.request("/v1/destinations/cotijuba", {
      headers: { [TOKEN]: token },
    });
    expect(publicWithToken.status).toBe(200);
    expect(publicWithToken.headers.get("cache-control")).toBe(
      "private, no-store",
    );
    expect((await app.request("/v1/destinations/cotijuba")).status).toBe(200);
    expect((await app.request("/v1/meta/build")).status).toBe(200);
    // Outside /v1/admin nothing changed: an unknown path is a 404.
    expect((await app.request("/v1/adminx")).status).toBe(404);
    expect((await app.request("/v1/nope")).status).toBe(404);
  });

  it("logs one auth_failed line per refusal: the reason and the request id, nothing else", async () => {
    const w = await world();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const cases: [name: string, token: string | undefined, reason: string][] =
        [
          ["a missing token", undefined, "token_missing"],
          [
            "an expired token",
            await tokenFor(EDITORS.a, { exp: NOW_S - 61 }),
            "expired",
          ],
          ["a wrong audience", await tokenFor(EDITORS.a, { aud: "x" }), "aud"],
          [
            "a wrong issuer",
            await tokenFor(EDITORS.a, { iss: "https://x.example" }),
            "iss",
          ],
          [
            "a bad signature",
            tamperSignature(await w.token(EDITORS.a)),
            "signature",
          ],
          ["alg none", await tokenFor(EDITORS.a, {}, { alg: "none" }), "alg"],
          [
            "an unknown kid",
            await tokenFor(EDITORS.a, {}, { kid: "key-9" }),
            "unknown_kid",
          ],
        ];
      const logged: unknown[] = [];
      for (const [name, token, reason] of cases) {
        spy.mockClear();
        const res = await w.get(WHOAMI, {
          headers: token === undefined ? {} : { [TOKEN]: token },
        });
        expect(res.status, name).toBe(401);
        expect(spy, name).toHaveBeenCalledTimes(1);
        const entries = byCategory(spy.mock.calls, "auth_failed");
        expect(entries, name).toEqual([
          {
            category: "auth_failed",
            reason,
            requestId: res.headers.get("x-request-id"),
          },
        ]);
        expect(Object.keys(entries[0]!).sort(), name).toEqual([
          "category",
          "reason",
          "requestId",
        ]);
        logged.push(...spy.mock.calls);
      }
      // No configuration: the log still says why, and still nothing else.
      spy.mockClear();
      await createApp({
        repo: createRepositoryContext({ DB: w.stand }),
      }).request(WHOAMI, { headers: { [TOKEN]: await w.token(EDITORS.a) } });
      expect(
        byCategory(spy.mock.calls, "auth_failed").map((entry) => entry.reason),
      ).toEqual(["config_missing"]);
      logged.push(...spy.mock.calls);
      const text = JSON.stringify(logged);
      for (const [, token] of cases) {
        for (const part of (token ?? "").split(".").filter(Boolean)) {
          expect(text, "a token segment in the log").not.toContain(part);
        }
      }
      expect(text).not.toContain("@");
      expect(text).not.toContain("editor");
    } finally {
      spy.mockRestore();
    }
  });

  it("a clock that cannot be read is a clean 500, never a pass", async () => {
    const w = await world();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const app = createApp({
        repo: createRepositoryContext({ DB: w.stand }),
        auth: w.auth,
        now: () => {
          throw new Error("injected: clock down");
        },
      });
      const res = await app.request(WHOAMI, {
        headers: { [TOKEN]: await w.token(EDITORS.a) },
      });
      expect(res.status).toBe(500);
      expect(
        ((await res.json()) as { error: { code: string } }).error.code,
      ).toBe("internal_error");
      expect(res.headers.get("cache-control")).toBe("no-store");
      // Without a token the clock is never read: still the plain 401.
      const anon = await app.request(WHOAMI);
      expect(anon.status).toBe(401);
      expect((await fingerprint(anon)).body).toBe(UNAUTHORIZED);
    } finally {
      spy.mockRestore();
    }
  });

  it("a denial is never dressed as a 401: a valid token with no grant is 403", async () => {
    const w = await world();
    const res = await w.get(WHOAMI, {
      headers: await bearing(w.token(EDITORS.b)),
    });
    expect(res.status).toBe(403);
    expect((await fingerprint(res)).body).toBe(FORBIDDEN);
  });
});
