// The scheduled entry of the API Worker (07-9): which destinations and
// stations are ingested, and the timer-backed dependencies of a real run.
// The Cloudflare trigger itself is not configured here (wrangler.toml is an
// owner step): this file only answers a scheduled event.
import type { RepositoryContext } from "@guia-la/db";

import { TIDE_INGEST_CRON } from "./ingest/cron";
import { FixtureTideProvider } from "./ingest/fixture-provider";
import { runIngest } from "./ingest/job";
import type { IngestDeps, IngestTarget, TargetOutcome } from "./ingest/job";
import type { TideProvider } from "./ingest/provider";

export { MAX_TARGETS } from "./ingest/job";

/**
 * One synthetic fixture target. It must not run in production as-is: the
 * rows are labeled "fixture" (owner item: replace the provider before any
 * deploy).
 */
export const TIDE_TARGETS: readonly IngestTarget[] = [
  {
    destinationSlug: "cotijuba",
    stationId: "Cotijuba synthetic station",
    provider: "fixture",
  },
];

export interface ScheduledEventLike {
  cron: string;
  scheduledTime: number;
}

export interface ScheduledOptions {
  deps: IngestDeps;
  providers?: Record<string, TideProvider>;
  targets?: readonly IngestTarget[];
}

/** Runs the ingest for a matching cron; any other cron does no work. */
export async function handleScheduled(
  event: ScheduledEventLike,
  ctx: RepositoryContext,
  opts: ScheduledOptions,
): Promise<TargetOutcome[]> {
  if (event.cron !== TIDE_INGEST_CRON) {
    opts.deps.log?.({ event: "unknown_cron", cron: event.cron });
    return [];
  }
  if (!Number.isSafeInteger(event.scheduledTime)) {
    throw new RangeError("invalid scheduledTime");
  }
  // The window is the local day of the EVENT, not of now(): a delayed
  // dispatch or a retry ingests the day it was meant for.
  return runIngest(
    ctx,
    opts.targets ?? TIDE_TARGETS,
    opts.providers ?? { fixture: new FixtureTideProvider() },
    opts.deps,
    new Date(event.scheduledTime),
  );
}

/** setTimeout-backed sleep and per-attempt deadline for a real run. */
export const realTimers: Pick<IngestDeps, "sleep" | "timeout"> = {
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  timeout: (ms, signal) =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      // A pending deadline must not keep the process (or a test) alive.
      (timer as unknown as { unref?: () => void }).unref?.();
      // The attempt settled: clear the deadline instead of leaving it armed.
      signal.addEventListener("abort", () => clearTimeout(timer), {
        once: true,
      });
    }),
};

/** One JSON object per line, the Worker log format. */
export const jsonLog: NonNullable<IngestDeps["log"]> = (event) => {
  console.log(JSON.stringify(event));
};
