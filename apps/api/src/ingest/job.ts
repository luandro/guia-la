// The scheduled ingest job (07-9): one destination's local day is fetched
// from a TideProvider, validated, retried a bounded number of times, and
// written through the repository. The clock, sleep and timeout are injected,
// so the retry and budget rules are testable without waiting.
import type { Repository, RepositoryContext } from "@guia-la/db";

import { endOfLocalDay, startOfLocalDay } from "../boats";
import type { Clock } from "../clock";
import {
  CRON_WALL_BUDGET_MS,
  PLAN_LIMITS,
  STATION_BOUND_MS,
  readPlan,
} from "../plan";
import type { CfPlan } from "../plan";
import {
  ATTEMPT_TIMEOUT_MS,
  BACKOFF_MS,
  MAX_ATTEMPTS,
  RUN_BUDGET_MS,
} from "./budget";
import { validateSeries } from "./provider";
import type { ProviderFailure, TideProvider, TideWindow } from "./provider";

// Re-exported: the job's callers and tests keep reading them from here.
export {
  ATTEMPT_TIMEOUT_MS,
  BACKOFF_MS,
  MAX_ATTEMPTS,
  RUN_BUDGET_MS,
} from "./budget";

/**
 * The free plan's cap: 8 targets x (2 reads + 4 attempts) = 48 <= 50 D1
 * queries per invocation. The scheduled run uses its plan's cap (07-14).
 */
export const MAX_TARGETS = PLAN_LIMITS.free.ingestMaxTargets;

export interface IngestDeps {
  now: Clock;
  /** Backoff between attempts (tests advance a fake clock here). */
  sleep(ms: number): Promise<void>;
  /**
   * Per-attempt deadline: resolves when the attempt took too long. `signal`
   * aborts when the attempt settles, so a timer-backed deadline can clear its
   * timer instead of leaving it armed.
   */
  timeout(ms: number, signal: AbortSignal): Promise<void>;
  log?(event: { event: string; [k: string]: unknown }): void;
  /** The Cloudflare plan the run is sized for; missing reads free (07-14). */
  plan?: CfPlan;
}

export interface IngestTarget {
  destinationSlug: string;
  stationId: string;
  provider: string;
}

export type StationOutcome =
  | { kind: "stored" | "superseded"; attempts: number; fetchedAt: number }
  | { kind: "failed"; attempts: number; reason: ProviderFailure };

export type TargetOutcome =
  | (StationOutcome & { target: IngestTarget })
  | {
      target: IngestTarget;
      kind: "skipped";
      reason: "unknown_destination" | "unknown_provider";
    }
  // Not looked at: the dispatch-wide wall budget has no room for it. Its
  // day is skipped, not retried.
  | { target: IngestTarget; kind: "deferred"; reason: "wall_budget" }
  | { target: IngestTarget; kind: "error" };

/** The local day of `at` in `zone`, as the half-open epoch-ms window. */
export function tideWindowOf(at: Date, zone: string): TideWindow {
  return {
    from: startOfLocalDay(at, zone).getTime(),
    to: endOfLocalDay(at, zone).getTime(),
  };
}

type Attempt =
  | { kind: "series"; series: unknown }
  | { kind: "failure"; reason: "provider_error" | "timeout" | "no_data" };

/** One provider call, raced against the attempt deadline. Never throws. */
async function attemptOnce(
  provider: TideProvider,
  stationId: string,
  window: TideWindow,
  deps: IngestDeps,
  timeoutMs: number,
): Promise<Attempt> {
  const request = new AbortController();
  const deadline = new AbortController();
  // The call sits inside the chain: a non-async adapter that throws before
  // returning a promise is a provider_error like a rejected one.
  const fetched = Promise.resolve()
    .then(() => provider.fetchSeries(stationId, window, request.signal))
    .then((r): Attempt =>
      r.ok
        ? { kind: "series", series: r.series }
        : { kind: "failure", reason: r.reason },
    )
    // The provider's message is never stored: only a fixed reason code.
    .catch((): Attempt => ({ kind: "failure", reason: "provider_error" }));
  const timedOut = deps
    .timeout(timeoutMs, deadline.signal)
    .then((): Attempt => {
      request.abort();
      return { kind: "failure", reason: "timeout" };
    });
  try {
    return await Promise.race([fetched, timedOut]);
  } finally {
    // Settled either way: clear the deadline's timer. The request itself is
    // aborted only by the timeout branch above.
    deadline.abort();
  }
}

/** One station's bounded fetch/validate/write loop. */
export async function ingestStation(
  repo: Repository,
  zone: string,
  provider: TideProvider,
  stationId: string,
  at: Date,
  deps: IngestDeps,
): Promise<StationOutcome> {
  const window = tideWindowOf(at, zone);
  const source = provider.source;
  const start = deps.now().getTime();
  const remaining = () => RUN_BUDGET_MS - (deps.now().getTime() - start);
  // Frozen before the first provider await and shared by every retry: a
  // delayed or retried run still orders by when it started.
  const fetchedAt = start;
  // The last failed attempt's reason, reported when a dispatch is refused.
  // With no attempt behind it (the clock jumped the whole budget), the run
  // failed like any other provider attempt.
  let lastReason: ProviderFailure = "provider_error";
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    // One sample per dispatch: the budget and the attempt timestamp describe
    // the same instant, and a spent budget refuses the dispatch instead of
    // arming the attempt with a zero or negative deadline.
    const attemptAt = deps.now().getTime();
    const budget = RUN_BUDGET_MS - (attemptAt - start);
    if (budget <= 0) {
      return { kind: "failed", attempts: attempt - 1, reason: lastReason };
    }
    const result = await attemptOnce(
      provider,
      stationId,
      window,
      deps,
      Math.min(ATTEMPT_TIMEOUT_MS, budget),
    );
    if (result.kind === "series") {
      const checked = validateSeries(result.series, stationId, window);
      if (!checked.ok) {
        // Deterministic: a retry cannot change the answer.
        await repo.tideIngest.recordFailure({
          source,
          attemptAt,
          reason: "invalid_output",
        });
        deps.log?.({
          event: "ingest_failed",
          reason: "invalid_output",
          attempt,
        });
        return { kind: "failed", attempts: attempt, reason: "invalid_output" };
      }
      const kind = await repo.tideIngest.storeSeries({
        stationId,
        source,
        fetchedAt,
        attemptedAt: attemptAt,
        validFrom: checked.series.validFrom,
        validUntil: checked.series.validUntil,
        points: checked.series.points.map((p) => ({
          at: p.at,
          height_m: p.heightM,
        })),
      });
      deps.log?.({
        event: kind === "stored" ? "ingest_stored" : "ingest_superseded",
        attempt,
      });
      return { kind, attempts: attempt, fetchedAt };
    }
    // Persist the attempt before sleeping, so a crash keeps the evidence.
    lastReason = result.reason;
    await repo.tideIngest.recordFailure({
      source,
      attemptAt,
      reason: result.reason,
    });
    deps.log?.({ event: "ingest_failed", reason: result.reason, attempt });
    if (result.reason === "no_data") {
      return { kind: "failed", attempts: attempt, reason: result.reason };
    }
    const backoff = BACKOFF_MS[attempt - 1];
    if (
      attempt === MAX_ATTEMPTS ||
      backoff === undefined ||
      remaining() < backoff
    ) {
      return { kind: "failed", attempts: attempt, reason: result.reason };
    }
    await deps.sleep(backoff);
    // The sleep may have overshot the budget: no further attempt then.
    if (remaining() <= 0) {
      return { kind: "failed", attempts: attempt, reason: result.reason };
    }
  }
  return { kind: "failed", attempts: MAX_ATTEMPTS, reason: "provider_error" };
}

/**
 * Every target in sequence; one target's failure never stops the next.
 *
 * Targets are processed in a rotated order that starts at the UTC day number
 * of `at` modulo the target count, wrapping around, so a deferred tail is not
 * always the same targets. The outcomes are returned in processing order,
 * not in the order of `targets`.
 *
 * A target deferred by the wall-budget check skips its day: the next run is
 * the next day's dispatch, so the skipped day is not retried. Residual
 * accepted risk: a single D1 call that hangs is not bounded by this code,
 * because a D1 await cannot be cancelled. Cloudflare ends the invocation at
 * the 15-minute wall limit; the targets not reached are then lost for that
 * day, as with a deferral.
 */
export async function runIngest(
  ctx: RepositoryContext,
  targets: readonly IngestTarget[],
  providers: Readonly<Record<string, TideProvider>>,
  deps: IngestDeps,
  at: Date = deps.now(),
): Promise<TargetOutcome[]> {
  if (targets.length > PLAN_LIMITS[readPlan(deps.plan)].ingestMaxTargets) {
    throw new RangeError("too many ingest targets");
  }
  // One sample for the whole dispatch: the wall-time check measures from
  // when the run started, not from when the next target did.
  const start = deps.now().getTime();
  // One rotation step per UTC day of the run's instant.
  const day = Math.floor(at.getTime() / 86_400_000);
  const first =
    targets.length === 0
      ? 0
      : ((day % targets.length) + targets.length) % targets.length;
  const out: TargetOutcome[] = [];
  let deferred = 0;
  let wallBudgetSpent = false;
  for (let i = 0; i < targets.length; i++) {
    const target = targets[(first + i) % targets.length]!;
    if (!wallBudgetSpent) {
      // A station that starts now may still run for STATION_BOUND_MS: its
      // worst case (every attempt to its deadline, every backoff) plus an
      // allowance for its D1 reads and writes, see plan.ts. The count cap
      // uses the same bound, so while every station stays within it the
      // deadline defers nothing the cap admitted; D1 work past the allowance
      // can still defer the tail.
      // Once one target no longer fits, no later one starts.
      wallBudgetSpent =
        deps.now().getTime() - start + STATION_BOUND_MS > CRON_WALL_BUDGET_MS;
    }
    if (wallBudgetSpent) {
      out.push({ target, kind: "deferred", reason: "wall_budget" });
      deferred += 1;
      continue;
    }
    const destinationId = await ctx.resolveDestination(target.destinationSlug);
    if (destinationId === null) {
      deps.log?.({
        event: "unknown_destination",
        slug: target.destinationSlug,
      });
      out.push({ target, kind: "skipped", reason: "unknown_destination" });
      continue;
    }
    const provider = providers[target.provider];
    if (provider === undefined) {
      deps.log?.({ event: "unknown_provider", provider: target.provider });
      out.push({ target, kind: "skipped", reason: "unknown_provider" });
      continue;
    }
    const repo = ctx.forDestination(destinationId);
    const destination = await repo.destination.get();
    if (destination === null) {
      out.push({ target, kind: "skipped", reason: "unknown_destination" });
      continue;
    }
    try {
      const outcome = await ingestStation(
        repo,
        destination.timeZone,
        provider,
        target.stationId,
        at,
        deps,
      );
      out.push({ ...outcome, target });
    } catch {
      // A write error is logged and the next target continues.
      deps.log?.({ event: "ingest_error", slug: target.destinationSlug });
      out.push({ target, kind: "error" });
    }
  }
  if (deferred > 0) {
    // One event for the run: how many targets were left for the next
    // dispatch, never which destination or station they belong to.
    deps.log?.({
      event: "ingest_deferred",
      reason: "wall_budget",
      count: deferred,
    });
  }
  return out;
}
