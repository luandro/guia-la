import type { CacheClass } from "@guia-la/contracts";
import type { MiddlewareHandler } from "hono";

import type { ApiEnv } from "../app";

export const CACHE_CONTROL: Record<CacheClass, string> = {
  "public-short": "public, max-age=60",
  "public-static": "public, max-age=86400",
  "no-store": "no-store",
  "private-no-store": "private, no-store",
};
const CREDENTIALS = ["authorization", "cookie", "cf-access-jwt-assertion"];

/**
 * Sets the route's cache class. A request that carries credentials is never
 * served a public class, and any non-2xx response is no-store. No cookies.
 */
export const cache =
  (cls: CacheClass): MiddlewareHandler<ApiEnv> =>
  async (c, next) => {
    const authed = CREDENTIALS.some((h) => c.req.header(h) !== undefined);
    const effective: CacheClass =
      authed && cls.startsWith("public") ? "private-no-store" : cls;
    c.set("cacheClass", effective);
    await next();
    const ok = c.res.status >= 200 && c.res.status < 300;
    c.res.headers.set(
      "Cache-Control",
      ok ? CACHE_CONTROL[effective] : "no-store",
    );
    c.res.headers.delete("Set-Cookie");
  };
