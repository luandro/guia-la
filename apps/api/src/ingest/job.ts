// The scheduled ingest job (07-9): one destination's local day is fetched
// from a TideProvider, validated, retried a bounded number of times, and
// written through the repository. The clock, sleep and timeout are injected,
// so the retry and budget rules are testable without waiting.
import type { Repository, RepositoryContext } from "@guia-la/db";

import { endOfLocalDay, startOfLocalDay } from "../boats";
import type { Clock } from "../clock";
import type { ProviderFailure, TideProvider, TideWindow } from "./provider";

/** 1 attempt + at most 3 retries (spec §8: "retries at most three times"). */
export const MAX_ATTEMPTS = 4;
/** Delay before attempt 2, 3 and 4. */
export const BACKOFF_MS = [1_000, 2_000, 4_000] as const;
/** One attempt may take this long before it counts as a timeout. */
export const ATTEMPT_TIMEOUT_MS = 15_000;
/** Backoff and attempts of one run stop after this much clock time. */
export const RUN_BUDGET_MS = 120_000;
/** 8 targets x (2 reads + 4 attempts) = 48 <= 50 D1 queries per invocation. */
export const MAX_TARGETS = 8;

export interface IngestDeps {
  now: Clock;
  /** Backoff between attempts (tests advance a fake clock here). */
  sleep(ms: number): Promise<void>;
  /** Per-attempt deadline: resolves when the attempt took too long. */
  timeout(ms: number): Promise<void>;
  log?(event: { event: string; [k: string]: unknown }): void;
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
  | { target: IngestTarget; kind: "error" };

/** The local day of `at` in `zone`, as the half-open epoch-ms window. */
export function tideWindowOf(at: Date, zone: string): TideWindow {
  return {
    from: startOfLocalDay(at, zone).getTime(),
    to: endOfLocalDay(at, zone).getTime(),
  };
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
  void repo;
  void zone;
  void provider;
  void stationId;
  void at;
  void deps;
  return { kind: "failed", attempts: 0, reason: "no_data" };
}

/** Every target in sequence; one target's failure never stops the next. */
export async function runIngest(
  ctx: RepositoryContext,
  targets: readonly IngestTarget[],
  providers: Readonly<Record<string, TideProvider>>,
  deps: IngestDeps,
  at: Date = deps.now(),
): Promise<TargetOutcome[]> {
  void ctx;
  void targets;
  void providers;
  void deps;
  void at;
  return [];
}
