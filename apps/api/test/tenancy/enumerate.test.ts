// Skeleton of the tenant A/B suite (spec req. 10). Every route PR adds its
// rows to ROUTE_TABLE; this file fails until it does, so a route cannot ship
// without tenancy classification. 07-12 adds the per-route A/B assertions.
import { describe, expect, it } from "vitest";

import { createApp } from "../../src/app";
import { ROUTE_TABLE, diffRouteTable } from "../../src/route-table";
import { testBindings } from "../helpers.test-helper";

const mounted = (app: ReturnType<typeof createApp>) =>
  app.routes
    .filter((r) => r.method !== "ALL")
    .map((r) => ({ method: r.method, path: r.path }));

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

  it("every row's cache class is what the route really sends", async () => {
    const app = createApp();
    for (const row of ROUTE_TABLE.filter(
      (r) => r.method === "GET" && !r.path.includes(":"),
    )) {
      const res = await app.request(row.path, {}, await testBindings());
      const cc = res.headers.get("cache-control") ?? "";
      expect(cc.startsWith("public"), row.path).toBe(
        row.cacheClass.startsWith("public"),
      );
    }
  });

  it("every protected row is private-no-store", () => {
    for (const row of ROUTE_TABLE) {
      if (row.auth !== "public")
        expect(row.cacheClass, row.path).toBe("private-no-store");
    }
  });
});
