import type { CacheClass } from "@guia-la/contracts";
import type { MiddlewareHandler } from "hono";

import type { ApiEnv } from "../app";
import { PLAN_LIMITS } from "../plan";

/**
 * The classes of the free plan. Both plans are identical today (see plan.ts);
 * the middleware reads the running plan's table, this export is for callers
 * that only need the default.
 */
export const CACHE_CONTROL: Record<CacheClass, string> =
  PLAN_LIMITS.free.cacheClasses;
const CREDENTIALS = ["authorization", "cookie", "cf-access-jwt-assertion"];

/**
 * Sets the route's cache class. A request that carries credentials is never
 * served a public class, and any non-2xx response is no-store. No cookies.
 */
export const cache =
  (
    cls: CacheClass,
    opts: { varyAcceptLanguage?: boolean } = {},
  ): MiddlewareHandler<ApiEnv> =>
  async (c, next) => {
    const authed = CREDENTIALS.some((h) => c.req.header(h) !== undefined);
    const effective: CacheClass =
      authed && cls.startsWith("public") ? "private-no-store" : cls;
    c.set("cacheClass", effective);
    await next();
    const ok = c.res.status >= 200 && c.res.status < 300;
    c.res.headers.set(
      "Cache-Control",
      ok
        ? freshControl(
            PLAN_LIMITS[c.get("plan") ?? "free"].cacheClasses[effective],
            c.get("maxAgeCap"),
          )
        : "no-store",
    );
    // Credentialed requests are served no-store, so a shared cache must never
    // answer them from a public entry. Vary values the route set (for example
    // Accept-Language) are kept; ours are appended. Locale is a ?locale= query
    // parameter, already part of the URL cache key.
    if (ok && effective.startsWith("public")) {
      const have = (c.res.headers.get("Vary") ?? "")
        .split(",")
        .map((v) => v.trim())
        .filter((v) => v !== "");
      // Vary: * already means "never reuse"; adding names would change it.
      if (!have.includes("*")) {
        const seen = new Set<string>();
        const merged = have.filter((v) => {
          const k = v.toLowerCase();
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
        const add = opts.varyAcceptLanguage
          ? [...CREDENTIALS_VARY, "Accept-Language"]
          : CREDENTIALS_VARY;
        for (const h of add) {
          if (!seen.has(h.toLowerCase())) merged.push(h);
        }
        c.res.headers.set("Vary", merged.join(", "));
      }
    }
    c.res.headers.delete("Set-Cookie");
  };

/**
 * A response whose answer expires never outlives it: max-age is the smaller
 * of the class value and the seconds left, and nothing left means no-store.
 */
function freshControl(base: string, remaining: number | undefined): string {
  if (remaining === undefined) return base;
  const match = /^public, max-age=(\d+)$/.exec(base);
  if (match === null) return base;
  if (remaining <= 0) return "no-store";
  return "public, max-age=" + Math.min(Number(match[1]), remaining);
}

const CREDENTIALS_VARY = ["Authorization", "Cookie", "Cf-Access-Jwt-Assertion"];

/** Fail closed: a route that never called cache() is no-store. */
export const defaultNoStore =
  (): MiddlewareHandler<ApiEnv> => async (c, next) => {
    await next();
    if (c.get("cacheClass") === undefined) {
      c.res.headers.set("Cache-Control", "no-store");
    }
  };
