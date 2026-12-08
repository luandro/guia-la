import type { MiddlewareHandler } from "hono";

import type { ApiEnv } from "../app";
import { rateLimitEnabled } from "../plan";
import type { CfPlan } from "../plan";
import { errorResponse } from "./error";

/** Methods that write: only these are rate limited. */
const WRITES = new Set(["POST", "PATCH", "PUT", "DELETE"]);

/**
 * Admin write rate limit (07-14). A no-op on the free plan or without the
 * RATE_LIMITER binding, so v1 runs unchanged on Free. The key is the caller's
 * address; the binding counts per key. A binding error is logged and the
 * request goes on: this is an abuse control, never the authorization check.
 */
export function rateLimit(
  plan: CfPlan,
  binding: unknown,
): MiddlewareHandler<ApiEnv> {
  return async (c, next) => {
    if (!WRITES.has(c.req.method) || !rateLimitEnabled(plan, binding)) {
      return next();
    }
    const key = c.req.header("cf-connecting-ip") ?? "unknown";
    let success: boolean;
    try {
      ({ success } = await binding.limit({ key }));
    } catch {
      console.error("rate limit check failed", { category: "rate_limit" });
      return next();
    }
    if (!success) {
      c.res = errorResponse(429, "rate_limited", c.get("requestId"));
      return;
    }
    await next();
  };
}
