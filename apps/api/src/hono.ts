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
 * Hono app that records which route entries come from use(). Method ALL on a
 * path looks the same whether it came from use() or all(), so the route table
 * and the 405 logic ask this registry instead of guessing from the path.
 * route() copies the marks from a mounted ApiHono, entry by entry, so mounting
 * and a sub-app's onError() wrapping do not change the classification.
 */
export class ApiHono extends Hono<ApiEnv> {
  constructor() {
    super();
    const use = this.use.bind(this) as (...args: unknown[]) => this;
    this.use = ((...args: unknown[]) => {
      const before = this.routes.length;
      const out = use(...args);
      for (const r of this.routes.slice(before)) MIDDLEWARE.add(r);
      return out;
    }) as typeof this.use;
    const route = this.route.bind(this) as unknown as (
      ...args: unknown[]
    ) => this;
    this.route = ((path: string, sub: { routes: object[] }) => {
      const before = this.routes.length;
      const out = route(path, sub);
      // Hono re-registers the sub-app's routes in order, one entry each.
      const added = this.routes.slice(before);
      const source = sub.routes;
      if (added.length === source.length) {
        added.forEach((r, i) => {
          if (MIDDLEWARE.has(source[i]!)) MIDDLEWARE.add(r);
        });
      }
      return out;
    }) as unknown as typeof this.route;
  }
}
