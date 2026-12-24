// Skeleton of the tenant A/B suite (spec req. 10). Every route PR adds its
// rows to ROUTE_TABLE; this file fails until it does, so a route cannot ship
// without tenancy classification. 07-12 adds the per-route A/B assertions.
import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import { createApp } from "../../src/app";
import worker from "../../src/index";
import { CACHE_CONTROL } from "../../src/middleware/cache";
import {
  MIDDLEWARE_PATHS,
  ROUTE_TABLE,
  diffRouteTable,
  findDuplicates,
  mountedRoutes as mounted,
} from "../../src/route-table";
import { TOKEN } from "../auth/route.test-helper";
import { testBindings } from "../helpers.test-helper";
import { EDITORS, world } from "../seed.test-helper";
import { AB_CASES } from "./ab-cases.test-helper";

describe("route table", () => {
  it("matches the mounted routes exactly", () => {
    expect(diffRouteTable(mounted(createApp()), ROUTE_TABLE)).toEqual({
      missing: [],
      extra: [],
    });
    expect(ROUTE_TABLE.length).toBeGreaterThan(0);
  });

  it("fails when a mounted route has no row", () => {
    const app = createApp();
    app.get("/v1/unlisted", (c) => c.text("x"));
    expect(diffRouteTable(mounted(app), ROUTE_TABLE).missing).toEqual([
      "GET /v1/unlisted",
    ]);
  });

  it("fails when a row has no mounted route", () => {
    const row = {
      method: "GET",
      path: "/v1/ghost",
      auth: "public",
      tenancy: "none",
      cacheClass: "no-store",
    } as const;
    expect(
      diffRouteTable(mounted(createApp()), [...ROUTE_TABLE, row]).extra,
    ).toEqual(["GET /v1/ghost"]);
  });

  it("every row's cache class is the exact header the route sends", async () => {
    const app = createApp();
    for (const row of ROUTE_TABLE.filter(
      (r) => r.method === "GET" && !r.path.includes(":"),
    )) {
      const res = await app.request(row.path, {}, await testBindings());
      expect(res.headers.get("cache-control"), row.path).toBe(
        CACHE_CONTROL[row.cacheClass],
      );
    }
  });

  it("an app.all endpoint needs a row (method ALL is tracked)", () => {
    const app = createApp();
    app.all("/v1/any", (c) => c.text("x"));
    expect(diffRouteTable(mounted(app), ROUTE_TABLE).missing).toEqual([
      "ALL /v1/any",
    ]);
  });

  it("a catch-all app.all endpoint needs a row, unlike middleware", () => {
    const app = createApp();
    app.all("/*", (c) => c.text("x"));
    expect(diffRouteTable(mounted(app), ROUTE_TABLE).missing).toEqual([
      "ALL /*",
    ]);
  });

  it("a handler in a mounted sub-app needs a row", () => {
    const app = createApp();
    const sub = new Hono();
    sub.get("/x", (c) => c.text("x"));
    sub.post("/y", (c) => c.text("y"));
    app.route("/v1/sub", sub);
    expect(diffRouteTable(mounted(app), ROUTE_TABLE).missing).toEqual([
      "GET /v1/sub/x",
      "POST /v1/sub/y",
    ]);
  });

  it("duplicate rows are reported", () => {
    expect(findDuplicates(ROUTE_TABLE)).toEqual([]);
    const row = ROUTE_TABLE[0]!;
    expect(findDuplicates([...ROUTE_TABLE, row])).toEqual([
      `${row.method} ${row.path}`,
    ]);
  });

  it("every protected row is private-no-store", () => {
    for (const row of ROUTE_TABLE) {
      if (row.auth !== "public")
        expect(row.cacheClass, row.path).toBe("private-no-store");
    }
  });
});

describe("tenant A/B rows", () => {
  const key = (r: { method: string; path: string }) => `${r.method} ${r.path}`;

  it("every scoped route has an A/B case, and every case a route", () => {
    const scoped = ROUTE_TABLE.filter((r) => r.tenancy === "scoped").map(key);
    expect(scoped.filter((k) => !(k in AB_CASES)).sort()).toEqual([]);
    expect(
      Object.keys(AB_CASES)
        .filter((k) => !scoped.includes(k))
        .sort(),
    ).toEqual([]);
    // Nine public reads (08-3a adds the schedule list and route detail, 08-5
    // the services list and detail), whoami, the four admin place routes
    // (07-6a), the three 07-6b writes, the six 08-5c editor service routes
    // and the 07-12 cost report.
    expect(scoped.length).toBe(24);
  });

  it("an editor-role token is 403 on every admin-only row", async () => {
    const w = await world();
    const admins = ROUTE_TABLE.filter((r) => r.auth === "admin");
    // A new admin route must bring its own denial case here.
    expect(admins.length).toBeGreaterThan(0);
    for (const row of admins) {
      const path = row.path.replace(":slug", "cotijuba");
      expect(path, row.path).not.toContain(":");
      const res = await w.get(path, {
        headers: { [TOKEN]: await w.token(EDITORS.a) },
      });
      // An editor of the destination, yet not an admin: forbidden.
      expect(res.status, row.path).toBe(403);
    }
  });

  it("Worker entry points are pinned", () => {
    // A queue or email handler cannot ship without updating this list.
    expect(Object.keys(worker).sort()).toEqual(["fetch", "scheduled"]);
  });

  it("every listed middleware path is a registered ALL route, and only those are", () => {
    const all = createApp().routes.filter((r) => r.method === "ALL");
    expect(new Set(all.map((r) => r.path))).toEqual(new Set(MIDDLEWARE_PATHS));
  });

  it.each(Object.keys(AB_CASES))("A/B: %s", async (k) => {
    await AB_CASES[k]!(await world());
  });

  it("every public data route sends the exact public-short header on 200", async () => {
    const w = await world();
    for (const path of [
      "/v1/destinations/cotijuba",
      "/v1/destinations/cotijuba/places",
      "/v1/destinations/cotijuba/places/praia",
    ]) {
      const res = await w.get(path);
      expect(res.status, path).toBe(200);
      expect(res.headers.get("cache-control"), path).toBe(
        CACHE_CONTROL["public-short"],
      );
    }
  });
});
