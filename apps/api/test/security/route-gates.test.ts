// D-13b route asserts (no visitor accounts in v1) over the REAL app object:
// the routes are enumerated from createApp()/the world's app, never a hand
// list. (a) every non-GET route is mounted behind accessAuth AND requireRole;
// (b) no path outside /v1/admin carries a segment that names a visitor account
// route - a guard on names, a heuristic, not a proof that none exists; (c) only
// /v1/admin treats cf-access-jwt-assertion as a credential. D-13b is still
// `proposed` (planning/decisions.md); this pins the policy the API implements.
import { metaSchema } from "@guia-la/contracts";
import { describe, expect, it } from "vitest";

import { createApp } from "../../src/app";
import { mountedRoutes, ROUTE_TABLE } from "../../src/route-table";
import { seedAdminPlaces, UUID } from "../admin/places.test-helper";
import { FORBIDDEN, TOKEN, fingerprint } from "../auth/route.test-helper";
import { EDITORS, SERVICE, world } from "../seed.test-helper";

const TOKEN_HEADER = TOKEN;
/**
 * A path segment naming something a visitor account route would carry. This is
 * a name guard, not an authorization check: a route called /v1/xyz could still
 * be a visitor account route, and the D-13b decision is what forbids it.
 */
const ACCOUNT_SEGMENT =
  /(^|\/)(login|logout|signup|register|session|account|password|oauth|callback|me|profile)(\/|$)/i;

/** Whether a path is under /v1/admin, matched on a segment boundary. */
const isAdminPath = (path: string): boolean =>
  path === "/v1/admin" || path.startsWith("/v1/admin/");

/** The visitor-account-looking paths of a route list: none may be outside /v1/admin. */
const visitorAccountPaths = (paths: string[]): string[] =>
  paths.filter((p) => !isAdminPath(p) && ACCOUNT_SEGMENT.test(p));

/** The route pattern with every parameter bound to a seeded value. */
const concrete = (path: string): string =>
  path
    .replace(":slug", "cotijuba")
    .replace(":placeSlug", "praia")
    .replace(":serviceSlug", "mototaxi")
    .replace(":serviceId", SERVICE.a)
    .replace(":placeId", UUID.a.draft)
    // routeIdOf("SEED-A pier", "SEED-A island"), the seeded route (08-3a).
    .replace(":routeId", "r-3306191e662d0acf");

/** A success envelope: the shared meta contract and a data member. */
async function expectOk(res: Response): Promise<Record<string, unknown>> {
  expect(res.status).toBe(200);
  const body = (await res.json()) as Record<string, unknown>;
  expect(body).toHaveProperty("data");
  expect(metaSchema.safeParse(body.meta).success).toBe(true);
  return body;
}

describe("D-13b route asserts", () => {
  // One entry per handler chain step: an endpoint with middleware appears
  // several times. The asserts want endpoints; a Map keyed by method and path
  // keeps the last entry of each.
  const endpoints = [
    ...new Map(
      mountedRoutes(createApp()).map((r) => [`${r.method} ${r.path}`, r]),
    ).values(),
  ];

  it("enumerates the real app: every endpoint is concrete-able", () => {
    expect(endpoints.length).toBeGreaterThan(0);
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

  it("(b) no visitor account path outside /v1/admin (a path-name guard)", () => {
    expect(
      visitorAccountPaths(endpoints.map((r) => r.path)),
      "a visitor account route would need a recorded D-13b change",
    ).toEqual([]);
  });

  it("(b) the path-name guard bites on planted routes and ignores admin ones", () => {
    expect(
      visitorAccountPaths([
        "/v1/meta/build",
        "/login",
        "/v1/session",
        "/v1/oauth/callback",
        "/v1/me",
        "/v1/profile/settings",
        "/v1/admin/destinations/:slug/whoami",
        // The admin prefix is a path segment, not a string prefix.
        "/v1/administer/login",
      ]),
    ).toEqual([
      "/login",
      "/v1/session",
      "/v1/oauth/callback",
      "/v1/me",
      "/v1/profile/settings",
      "/v1/administer/login",
    ]);
  });

  it("(c) only /v1/admin reads the Access token header as a credential", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    // Every admin GET the table classifies is really mounted: a handler
    // deleted from the app must fail here, not just leave the loop shorter.
    const adminGets = ROUTE_TABLE.filter(
      (r) => r.method === "GET" && r.auth !== "public",
    );
    expect(adminGets.length).toBeGreaterThan(0);
    for (const row of adminGets) {
      expect(
        endpoints.some((r) => r.method === row.method && r.path === row.path),
        row.path,
      ).toBe(true);
    }
    const privileged = {
      editor: await w.token(EDITORS.a),
      admin: await w.token(EDITORS.adminA),
    };
    const roleless = await w.token(EDITORS.stranger);
    for (const r of endpoints.filter((x) => x.method === "GET")) {
      const path = concrete(r.path);
      if (r.path.startsWith("/v1/admin/")) {
        // The Access header authenticates and the route's role gate answers:
        // a token with the role the route asks for is a 200 success envelope.
        const row = ROUTE_TABLE.find(
          (t) => t.method === r.method && t.path === r.path,
        );
        if (row === undefined)
          throw new Error("no route table row for " + path);
        const token =
          row.auth === "admin" ? privileged.admin : privileged.editor;
        await expectOk(
          await w.get(path, { headers: { [TOKEN_HEADER]: token } }),
        );
        // The same token in Authorization is not a credential here.
        const viaAuthorization = await w.get(path, {
          headers: { authorization: "Bearer " + token },
        });
        expect(viaAuthorization.status, r.path).toBe(401);
        // A verified token with no role is refused, with the forbidden body.
        const denied = await w.get(path, {
          headers: { [TOKEN_HEADER]: roleless },
        });
        expect(denied.status, r.path).toBe(403);
        expect((await fingerprint(denied)).body, r.path).toBe(FORBIDDEN);
      } else {
        // The same header is not a credential on a public route: no token and
        // a garbage one both answer the same 200. Its only effect is the
        // mandated cache downgrade (a credentialed request is never served a
        // public class), so meta.cache is the one field that moves.
        const plain = await expectOk(await w.get(path));
        const garbage = await expectOk(
          await w.get(path, { headers: { [TOKEN_HEADER]: "not.a.token" } }),
        );
        expect(garbage, r.path).toEqual({
          ...plain,
          meta: { ...(plain.meta as object), cache: "private-no-store" },
        });
      }
    }
  });
});
