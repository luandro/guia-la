import type { MiddlewareHandler } from "hono";

import type { ApiEnv } from "../app";
import { rateLimitEnabled } from "../plan";
import type { CfPlan } from "../plan";
import { authenticatedEmailOf } from "./auth";
import { errorResponse } from "./error";

/** Methods that write: only these are rate limited. */
const WRITES = new Set(["POST", "PATCH", "PUT", "DELETE"]);

/**
 * The key one verified editor is counted under: "editor:" and the hex SHA-256
 * of the Access email. A hash keeps the raw email out of the binding's keys.
 */
async function editorKey(email: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(email),
  );
  const hex = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return "editor:" + hex;
}

/**
 * Admin write rate limit (07-14). A no-op on the free plan or without the
 * RATE_LIMITER binding, so v1 runs unchanged on Free. The key is the verified
 * Access identity (hashed), never the caller's address; the binding counts per
 * key. A binding error is logged and the request goes on: this is an abuse
 * control, never the authorization check. With no verified identity (which
 * cannot happen after accessAuth) nothing is limited.
 */
export function rateLimit(
  plan: CfPlan,
  binding: unknown,
): MiddlewareHandler<ApiEnv> {
  return async (c, next) => {
    if (!WRITES.has(c.req.method) || !rateLimitEnabled(plan, binding)) {
      return next();
    }
    const email = authenticatedEmailOf(c);
    if (email === undefined) return next();
    let success: boolean;
    try {
      ({ success } = await binding.limit({ key: await editorKey(email) }));
    } catch {
      // Never the email or the key: the category is all a log needs.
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
