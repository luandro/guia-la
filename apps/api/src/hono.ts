import { Hono } from "hono";

import type { ApiEnv } from "./app";

/** Handlers registered through app.use(): middleware, never endpoints. */
const MIDDLEWARE = new WeakSet<object>();

/** True when this route entry came from app.use() (not app.all/get/...). */
export const isMiddlewareRoute = (r: { handler?: unknown }): boolean =>
  typeof r.handler === "function" && MIDDLEWARE.has(r.handler);

/**
 * Hono app that records every handler passed to use(). Method ALL on a path
 * looks the same whether it came from use() or all(), so the route table and
 * the 405 logic ask this registry instead of guessing from the path.
 */
export class ApiHono extends Hono<ApiEnv> {
  constructor() {
    super();
    const use = this.use.bind(this) as (...args: unknown[]) => this;
    this.use = ((...args: unknown[]) => {
      for (const a of args) if (typeof a === "function") MIDDLEWARE.add(a);
      return use(...args);
    }) as typeof this.use;
  }
}
