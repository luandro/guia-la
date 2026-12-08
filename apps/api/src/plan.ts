// Cloudflare plan sizing (07-14): one Worker var, CF_PLAN, chooses the limits
// the API runs under. Default free; a missing or unknown value reads free, so
// a typo never unlocks paid-only behaviour. Paid-only behaviour turns on only
// when CF_PLAN is "paid" AND the binding it needs exists.
//
// Limits, primary docs fetched 2026-12-08:
// - Workers https://developers.cloudflare.com/workers/platform/limits/ :
//   Free 100,000 requests/day, 10 ms CPU per request, 50 subrequests per
//   request, 5 cron triggers per account; Paid 30 s CPU default (up to 5 min),
//   10,000 subrequests, 1,000 cron triggers. A Cron Trigger invocation has a
//   15-minute wall-time limit on both plans.
// - D1 https://developers.cloudflare.com/d1/platform/limits/ : 50 queries per
//   Worker invocation (Free), 1000 (Paid); 500 MB (Free) / 10 GB (Paid) max DB.
// - D1 pricing https://developers.cloudflare.com/d1/platform/pricing/ :
//   Free 5M rows read/day, 100k rows written/day.
// - Rate Limiting binding
//   https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/ :
//   Free-plan availability is not stated, so it is treated as paid-only.
import {
  ATTEMPT_TIMEOUT_MS,
  BACKOFF_MS,
  MAX_ATTEMPTS,
  RUN_BUDGET_MS,
} from "./ingest/budget";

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

/**
 * One station's worst case: every attempt runs to its deadline and every
 * backoff runs. Derived from the job's constants, never spelled out, so a
 * change to either moves the target cap with it.
 */
export const STATION_WORST_MS =
  MAX_ATTEMPTS * ATTEMPT_TIMEOUT_MS +
  BACKOFF_MS.reduce((sum, ms) => sum + ms, 0);

/**
 * The wall time one Cron Trigger invocation may use:
 * https://developers.cloudflare.com/workers/platform/limits/ gives 15 minutes
 * on both plans. 60 s of margin is kept for the rest of the dispatch (setup,
 * destination reads, the meter flush), so the ingest itself plans to 14 min.
 */
export const CRON_WALL_BUDGET_MS = 15 * 60_000 - 60_000;

/**
 * What one station may still burn after a dispatch decides to start it. The
 * station's own RUN_BUDGET_MS bounds its provider attempts and backoff, but
 * the last attempt may start just under that budget and then run its full
 * ATTEMPT_TIMEOUT_MS, so the budget plus one attempt is the widest bound the
 * job's constants can promise. D1 reads and writes are not counted by
 * RUN_BUDGET_MS at all; they are the reason runIngest needs a separate
 * dispatch-wide check instead of trusting the target cap alone.
 */
export const STATION_DISPATCH_BOUND_MS = RUN_BUDGET_MS + ATTEMPT_TIMEOUT_MS;

export interface PlanLimits {
  /** D1 queries one Worker invocation may run. */
  d1QueriesPerInvocation: number;
  /** Outbound subrequests one Worker invocation may make. */
  subrequestsPerInvocation: number;
  /** Ingest targets one scheduled run may take. */
  ingestMaxTargets: number;
}

/**
 * One plan's limits. Targets are capped by three independent budgets: each
 * needs QUERIES_PER_TARGET D1 queries, can make SUBREQUESTS_PER_TARGET
 * fetches, and can burn STATION_WORST_MS of wall time. RUN_BUDGET_MS bounds
 * one station only, and runIngest runs targets one after another, so the
 * Cron Trigger's wall time is what the third term protects.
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
      Math.floor(CRON_WALL_BUDGET_MS / STATION_WORST_MS),
    ),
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
