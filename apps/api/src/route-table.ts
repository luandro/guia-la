import type { CacheClass } from "@guia-la/contracts";

import { isMiddlewareRoute } from "./hono";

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
  ...[
    "/v1/destinations/:slug",
    "/v1/destinations/:slug/places",
    "/v1/destinations/:slug/places/:placeSlug",
    "/v1/destinations/:slug/boats/next",
    "/v1/destinations/:slug/boats/schedules",
    "/v1/destinations/:slug/boats/routes/:routeId",
    "/v1/destinations/:slug/tides",
    // 08-5: the local services directory.
    "/v1/destinations/:slug/services",
    "/v1/destinations/:slug/services/:serviceSlug",
  ].map((path) => ({
    method: "GET",
    path,
    auth: "public" as const,
    tenancy: "scoped" as const,
    cacheClass: "public-short" as const,
  })),
  {
    method: "GET",
    path: "/v1/admin/destinations/:slug/whoami",
    auth: "editor",
    tenancy: "scoped",
    cacheClass: "private-no-store",
  },
  // 08-5c: the editor routes of local services.
  ...(
    [
      ["GET", "/v1/admin/destinations/:slug/services"],
      ["POST", "/v1/admin/destinations/:slug/services"],
      ["GET", "/v1/admin/destinations/:slug/services/:serviceId"],
      ["PATCH", "/v1/admin/destinations/:slug/services/:serviceId"],
      ["POST", "/v1/admin/destinations/:slug/services/:serviceId/publish"],
      ["POST", "/v1/admin/destinations/:slug/services/:serviceId/unpublish"],
    ] as const
  ).map(([method, path]) => ({
    method,
    path,
    auth: "editor" as const,
    tenancy: "scoped" as const,
    cacheClass: "private-no-store" as const,
  })),
  // 07-12: the cost report is for an admin of the path's destination.
  {
    method: "GET",
    path: "/v1/admin/destinations/:slug/cost",
    auth: "admin",
    tenancy: "scoped",
    cacheClass: "private-no-store",
  },
  // 07-6a: the drafts of the path's destination, and the writes on a place.
  ...(
    [
      ["GET", "/v1/admin/destinations/:slug/places"],
      ["POST", "/v1/admin/destinations/:slug/places"],
      ["GET", "/v1/admin/destinations/:slug/places/:placeId"],
      ["PATCH", "/v1/admin/destinations/:slug/places/:placeId"],
    ] as const
  ).map(([method, path]) => ({
    method,
    path,
    auth: "editor" as const,
    tenancy: "scoped" as const,
    cacheClass: "private-no-store" as const,
  })),
  // 07-6b: the publish transitions and the media registration.
  ...(
    [
      ["POST", "/v1/admin/destinations/:slug/places/:placeId/publish"],
      ["POST", "/v1/admin/destinations/:slug/places/:placeId/unpublish"],
      ["POST", "/v1/admin/destinations/:slug/places/:placeId/media"],
    ] as const
  ).map(([method, path]) => ({
    method,
    path,
    auth: "editor" as const,
    tenancy: "scoped" as const,
    cacheClass: "private-no-store" as const,
  })),
];

/**
 * The middleware paths the app registers today (method ALL, from app.use()).
 * The tenancy suite pins this list; mountedRoutes() itself uses the marks.
 */
export const MIDDLEWARE_PATHS: ReadonlySet<string> = new Set([
  "/*",
  // The Access token check (07-5): every /v1/admin path, known or not.
  "/v1/admin/*",
]);

/**
 * The real endpoints of an app, method ALL included. Handlers registered via
 * app.use() (see ApiHono) are middleware; everything else, including
 * app.all("/*"), must have a row.
 */
export function mountedRoutes(app: {
  routes: { method: string; path: string; handler?: unknown }[];
}) {
  return app.routes
    .filter((r) => !isMiddlewareRoute(r))
    .map((r) => ({ method: r.method, path: r.path }));
}

/** Rows listed more than once (a Set would hide them). */
export function findDuplicates(table: RouteRow[]): string[] {
  const seen = new Set<string>();
  const dup = new Set<string>();
  for (const r of table) {
    const k = key(r);
    if (seen.has(k)) dup.add(k);
    seen.add(k);
  }
  return [...dup].sort();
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
