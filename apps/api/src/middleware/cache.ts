import type { MiddlewareHandler } from "hono";
// RED stub
export const cache =
  (cls: string): MiddlewareHandler =>
  async (c, next) => {
    void cls;
    await next();
  };
