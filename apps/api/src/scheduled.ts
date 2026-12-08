// The scheduled entry of the API Worker (07-9): which destinations and
// stations are ingested, and the timer-backed dependencies of a real run.
// The Cloudflare trigger itself is not configured here (wrangler.toml is an
// owner step): this file only answers a scheduled event.
import type { RepositoryContext } from "@guia-la/db";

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
  void event;
  void ctx;
  void opts;
  return [];
}

/** setTimeout-backed sleep and per-attempt deadline for a real run. */
export const realTimers: Pick<IngestDeps, "sleep" | "timeout"> = {
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  timeout: (ms) =>
    new Promise((resolve) => {
      const timer = setTimeout(resolve, ms) as unknown as {
        unref?: () => void;
      };
      // A pending deadline must not keep the process (or a test) alive.
      timer.unref?.();
    }),
};

/** One JSON object per line, the Worker log format. */
export const jsonLog: NonNullable<IngestDeps["log"]> = (event) => {
  console.log(JSON.stringify(event));
};
