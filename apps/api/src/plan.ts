// Cloudflare plan sizing (07-14): one Worker var, CF_PLAN, chooses the limits
// the API runs under. Default free; a missing or unknown value reads free, so
// a typo never unlocks paid-only behaviour. Paid-only behaviour turns on only
// when CF_PLAN is "paid" AND the binding it needs exists.
//
// Limits, primary docs fetched 2026-12-08:
// - Workers https://developers.cloudflare.com/workers/platform/limits/ :
//   Free 100,000 requests/day, 10 ms CPU per request, 50 subrequests per
//   request, 5 cron triggers per account; Paid 30 s CPU default (up to 5 min),
//   10,000 subrequests, 1,000 cron triggers.
// - D1 https://developers.cloudflare.com/d1/platform/limits/ : 50 queries per
//   Worker invocation (Free), 1000 (Paid); 500 MB (Free) / 10 GB (Paid) max DB.
// - D1 pricing https://developers.cloudflare.com/d1/platform/pricing/ :
//   Free 5M rows read/day, 100k rows written/day.
// - Rate Limiting binding
//   https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/ :
//   Free-plan availability is not stated, so it is treated as paid-only.
import type { CacheClass } from "@guia-la/contracts";

export type CfPlan = "free" | "paid";

/** The only value that means paid: everything else (missing included) is free. */
export function readPlan(raw: unknown): CfPlan {
  return raw === "paid" ? "paid" : "free";
}

/**
 * One ingest target costs at most this many D1 queries: 2 destination reads
 * plus 4 provider attempts (1 attempt + 3 retries), see ingest/job.ts.
 */
export const QUERIES_PER_TARGET = 6;
/** One target may make a provider fetch per attempt: at most 4 subrequests. */
export const SUBREQUESTS_PER_TARGET = 4;

export interface PlanLimits {
  /** D1 queries one Worker invocation may run. */
  d1QueriesPerInvocation: number;
  /** Outbound subrequests one Worker invocation may make. */
  subrequestsPerInvocation: number;
  /** Ingest targets one scheduled run may take. */
  ingestMaxTargets: number;
  /** Response freshness per cache class. */
  cacheClasses: Record<CacheClass, string>;
}

/**
 * The cache classes do not differ by plan yet: a Worker runs before any CDN
 * cache and this one has no Cache API, so max-age only tells clients (and any
 * proxy in front) how long an answer stays fresh. The table is per plan
 * anyway, so a plan-specific class is a one-line change when it matters.
 */
const CACHE_CLASSES: Record<CacheClass, string> = {
  "public-short": "public, max-age=60",
  "public-static": "public, max-age=86400",
  "no-store": "no-store",
  "private-no-store": "private, no-store",
};

/**
 * One plan's limits. Targets are capped by both budgets: each needs
 * QUERIES_PER_TARGET D1 queries and can make SUBREQUESTS_PER_TARGET fetches.
 */
function limits(
  d1QueriesPerInvocation: number,
  subrequestsPerInvocation: number,
): PlanLimits {
  return {
    d1QueriesPerInvocation,
    subrequestsPerInvocation,
    ingestMaxTargets: Math.min(
      Math.floor(d1QueriesPerInvocation / QUERIES_PER_TARGET),
      Math.floor(subrequestsPerInvocation / SUBREQUESTS_PER_TARGET),
    ),
    cacheClasses: CACHE_CLASSES,
  };
}

export const PLAN_LIMITS: Record<CfPlan, PlanLimits> = {
  free: limits(50, 50),
  paid: limits(1000, 10_000),
};

/** What the paid plan's RATE_LIMITER binding offers (Workers Rate Limiting). */
export interface RateLimiterBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/**
 * Rate limiting is paid-only: the binding's Free-plan availability is not
 * documented, so it turns on only when the plan says paid AND the deployment
 * provided a binding with a limit() function.
 */
export function rateLimitEnabled(
  plan: CfPlan,
  binding: unknown,
): binding is RateLimiterBinding {
  return (
    plan === "paid" &&
    typeof binding === "object" &&
    binding !== null &&
    typeof (binding as { limit?: unknown }).limit === "function"
  );
}
