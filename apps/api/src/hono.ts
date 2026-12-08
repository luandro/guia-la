import { Hono } from "hono";

import type { ApiEnv } from "./app";

/**
 * Route entries that came from app.use(): middleware, never endpoints.
 * Keyed by the entry object, which is unique per app instance and route, so a
 * function shared between apps or between use() and all() cannot leak the mark.
 */
const MIDDLEWARE = new WeakSet<object>();

/** True when this route entry came from app.use() (not app.all/get/...). */
export const isMiddlewareRoute = (r: object): boolean => MIDDLEWARE.has(r);

/**
 * Wrap use() and route() on one Hono instance so they mark entries. Applied to
 * every ApiHono and to every basePath() view of one: Hono's basePath() returns
 * a plain Hono sharing the routes array, which would otherwise register
 * middleware unmarked.
 */
function install(app: Hono<ApiEnv>): void {
  const basePath = app.basePath.bind(app) as (path: string) => Hono<ApiEnv>;
  app.basePath = ((path: string) => {
    const view = basePath(path);
    install(view);
    return view;
  }) as typeof app.basePath;
  const use = app.use.bind(app) as (...args: unknown[]) => unknown;
  app.use = ((...args: unknown[]) => {
    const before = app.routes.length;
    const out = use(...args);
    for (const r of app.routes.slice(before)) MIDDLEWARE.add(r);
    return out;
  }) as typeof app.use;
  const route = app.route.bind(app) as unknown as (
    ...args: unknown[]
  ) => unknown;
  app.route = ((path: string, sub: { routes: object[] }) => {
    // Snapshot: a basePath() view of this app shares its routes array, which
    // grows while route() registers copies.
    const source = [...sub.routes];
    const before = app.routes.length;
    const out = route(path, sub);
    // Hono re-registers the sub-app's routes in order, one entry each.
    const added = app.routes.slice(before);
    if (added.length === source.length) {
      added.forEach((r, i) => {
        if (MIDDLEWARE.has(source[i]!)) MIDDLEWARE.add(r);
      });
    }
    return out;
  }) as unknown as typeof app.route;
}

/**
 * Hono app that records which route entries come from use(). Method ALL on a
 * path looks the same whether it came from use() or all(), so the route table
 * and the 405 logic ask this registry instead of guessing from the path.
 * route() copies the marks from a mounted ApiHono, entry by entry, so mounting
 * and a sub-app's onError() wrapping do not change the classification.
 */
export class ApiHono extends Hono<ApiEnv> {
  constructor() {
    super();
    install(this);
  }
}
