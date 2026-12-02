import { vi } from "vitest";

import { belemInstant } from "./belem";

/**
 * Fake-timer wrappers pinned to an America/Belem wall time.
 *
 * Failure class served: a clock-sensitive test that leaves real timers (or
 * the host clock) in place, so it flakes near a midnight/deadline boundary
 * and cannot be advanced deterministically.
 */

/**
 * Install Vitest fake timers at `isoLocal` (America/Belem), run `fn`, then
 * always restore real timers — including when `fn` throws or rejects.
 * Returns whatever `fn` returns.
 */
export async function withBelemClock<T>(
  isoLocal: string,
  fn: () => T | Promise<T>,
): Promise<T> {
  vi.useFakeTimers({ now: belemInstant(isoLocal) });
  try {
    return await fn();
  } finally {
    vi.useRealTimers();
  }
}

/**
 * Install fake timers at `isoLocal` and return the restore function for an
 * `afterEach` hook. Use when a suite needs the clock pinned across several
 * tests rather than inside one callback.
 */
export function useBelemClock(isoLocal: string): () => void {
  vi.useFakeTimers({ now: belemInstant(isoLocal) });
  return () => {
    vi.useRealTimers();
  };
}
