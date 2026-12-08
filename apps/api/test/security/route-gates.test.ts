// D-13b route asserts (no visitor accounts in v1) over the REAL app object:
// the routes are enumerated from createApp()/the world's app, never a hand
// list. (a) every non-GET route is mounted behind accessAuth AND requireRole;
// (b) no visitor account route exists outside /v1/admin; (c) only /v1/admin
// treats cf-access-jwt-assertion as a credential. D-13b is still `proposed`
// (planning/decisions.md); this pins the policy the API implements.
import { describe, expect, it } from "vitest";

import { createApp } from "../../src/app";
import { mountedRoutes } from "../../src/route-table";
import { EDITORS, world } from "../seed.test-helper";

const TOKEN_HEADER = "cf-access-jwt-assertion";
/** Words a visitor account route would carry. Admin paths are excluded. */
const ACCOUNT_PATH =
  /(login|logout|signup|register|session|account|password|oauth|callback)/i;

/** The visitor-account paths of a route list: none may be outside /v1/admin. */
const visitorAccountPaths = (paths: string[]): string[] =>
  paths.filter((p) => !p.startsWith("/v1/admin") && ACCOUNT_PATH.test(p));

/** The route pattern with every parameter bound to a seeded value. */
const concrete = (path: string): string =>
  path
    .replace(":slug", "cotijuba")
    .replace(":placeSlug", "praia")
    .replace(":placeId", "pa-praia");

describe("D-13b route asserts", () => {
  // One entry per handler chain step: an endpoint with middleware appears
  // several times. The asserts want endpoints, so keep the first of each.
  const endpoints = [
    ...new Map(
      mountedRoutes(createApp()).map((r) => [`${r.method} ${r.path}`, r]),
    ).values(),
  ];

  it("enumerates the real app: every endpoint is concrete-able", () => {
    expect(endpoints.length).toBeGreaterThan(0);
    const keys = endpoints.map((r) => `${r.method} ${r.path}`);
    expect(new Set(keys).size).toBe(keys.length);
    for (const r of endpoints) expect(concrete(r.path)).not.toContain(":");
  });

  it("(a) every non-GET route is behind accessAuth and requireRole", async () => {
    const w = await world();
    const nonGet = endpoints.filter((r) => r.method !== "GET");
    expect(nonGet.length).toBeGreaterThan(0);
    const stranger = await w.token(EDITORS.stranger);
    for (const r of nonGet) {
      const path = concrete(r.path);
      // Every write is an admin route today: no public non-GET endpoint.
      expect(r.path, r.path).toMatch(/^\/v1\/admin\//);
      // accessAuth: no token is refused before any handler runs.
      const anonymous = await w.get(path, { method: r.method });
      expect(anonymous.status, r.path).toBe(401);
      // A valid token with no role for the destination is 403. That proves
      // accessAuth ran first and authenticated (requireRole throws a 500 when
      // nobody is) and that requireRole refused.
      const denied = await w.get(path, {
        method: r.method,
        headers: { [TOKEN_HEADER]: stranger },
      });
      expect(denied.status, r.path).toBe(403);
    }
  });

  it("(b) no visitor account route outside /v1/admin", () => {
    expect(
      visitorAccountPaths(endpoints.map((r) => r.path)),
      "a visitor account route would need a recorded D-13b change",
    ).toEqual([]);
  });

  it("(b) the check bites on a planted route and ignores admin ones", () => {
    expect(
      visitorAccountPaths([
        "/v1/meta/build",
        "/login",
        "/v1/session",
        "/v1/oauth/callback",
        "/v1/admin/destinations/:slug/whoami",
      ]),
    ).toEqual(["/login", "/v1/session", "/v1/oauth/callback"]);
  });

  it("(c) only /v1/admin reads the Access token header as a credential", async () => {
    const w = await world();
    const token = await w.token(EDITORS.a);
    for (const r of endpoints.filter((x) => x.method === "GET")) {
      const path = concrete(r.path);
      if (r.path.startsWith("/v1/admin/")) {
        // The Access header authenticates: never a 401 with a valid token.
        const viaAccess = await w.get(path, {
          headers: { [TOKEN_HEADER]: token },
        });
        expect(viaAccess.status, r.path).not.toBe(401);
        // The same token anywhere else is not a credential.
        const viaAuthorization = await w.get(path, {
          headers: { authorization: "Bearer " + token },
        });
        expect(viaAuthorization.status, r.path).toBe(401);
      } else {
        // A public route's answer (its data) does not depend on the header:
        // only the mandated credential no-store downgrade changes.
        const plain = await w.get(path);
        const viaAccess = await w.get(path, {
          headers: { [TOKEN_HEADER]: token },
        });
        expect(viaAccess.status, r.path).toBe(plain.status);
        const [a, b] = await Promise.all([viaAccess.json(), plain.json()]);
        expect((a as { data: unknown }).data, r.path).toEqual(
          (b as { data: unknown }).data,
        );
      }
    }
  });
});
