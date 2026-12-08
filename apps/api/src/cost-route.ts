// The cost ledger's route key (07-12): the matched route pattern, never the
// requested path, so a slug or an id never becomes a ledger key, and the set
// of keys stays as small as the route table.
import type { Context } from "hono";
import { matchedRoutes } from "hono/route";

import type { ApiEnv } from "./app";
import { isMiddlewareRoute } from "./hono";

/** The key of a request the router matched nothing for. */
export const UNMATCHED = "UNMATCHED";

/**
 * Routes whose own traffic is never counted: reading the report must not add
 * to it (no self-counting). Their scoped statements still run through the
 * request meter; the meter is simply never flushed for them.
 */
export const UNMETERED_ROUTES: ReadonlySet<string> = new Set([
  "GET /v1/admin/destinations/:slug/cost",
]);

/** "METHOD /route/:pattern" of the last matched endpoint, or UNMATCHED. */
export function routeKey(c: Context<ApiEnv>): string {
  // Hono answers HEAD through the GET handler: it is that route's work, so it
  // is keyed as GET (a HEAD of the cost report must not count itself).
  const method = c.req.method === "HEAD" ? "GET" : c.req.method;
  const routes = matchedRoutes(c);
  for (let i = routes.length - 1; i >= 0; i--) {
    const route = routes[i]!;
    if (!isMiddlewareRoute(route)) return `${method} ${route.path}`;
  }
  return UNMATCHED;
}
