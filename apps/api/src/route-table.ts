import type { CacheClass } from "@guia-la/contracts";

export interface RouteRow {
  method: string;
  path: string;
  auth: "public" | "editor" | "admin";
  tenancy: "scoped" | "none";
  cacheClass: CacheClass;
}

/** Every mounted route, classified. Each route PR adds its rows here. */
export const ROUTE_TABLE: RouteRow[] = [
  {
    method: "GET",
    path: "/v1/meta/build",
    auth: "public",
    tenancy: "none",
    cacheClass: "public-short",
  },
];

/** RED stub: replaced in the green commit. */
export function mountedRoutes(app: {
  routes: { method: string; path: string }[];
}) {
  return app.routes
    .filter((r) => r.method !== "ALL")
    .map((r) => ({ method: r.method, path: r.path }));
}

/** RED stub */
export function findDuplicates(table: RouteRow[]): string[] {
  void table;
  return [];
}

const key = (r: { method: string; path: string }) => `${r.method} ${r.path}`;

/** missing: mounted without a row; extra: a row with no mounted route. */
export function diffRouteTable(
  mounted: { method: string; path: string }[],
  table: RouteRow[],
) {
  const m = new Set(mounted.map(key));
  const t = new Set(table.map(key));
  return {
    missing: [...m].filter((k) => !t.has(k)).sort(),
    extra: [...t].filter((k) => !m.has(k)).sort(),
  };
}
