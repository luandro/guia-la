// The ingest job's attempt and time budget constants. They live here, apart
// from job.ts, so plan.ts can derive the per-invocation target cap from them
// without importing the job that imports plan.ts.

/** 1 attempt + at most 3 retries (spec §8: "retries at most three times"). */
export const MAX_ATTEMPTS = 4;
/** Delay before attempt 2, 3 and 4. */
export const BACKOFF_MS = [1_000, 2_000, 4_000] as const;
/** One attempt may take this long before it counts as a timeout. */
export const ATTEMPT_TIMEOUT_MS = 15_000;
/** Backoff and attempts of one station's run stop after this much clock time. */
export const RUN_BUDGET_MS = 120_000;
