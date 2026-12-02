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
 *
 * Refuses to run when fake timers are already installed: installing a second
 * clock would silently discard the caller's pinned time, so this throws and
 * leaves the caller's clock untouched.
 */
export async function withBelemClock<T>(
  isoLocal: string,
  fn: () => T | Promise<T>,
): Promise<T> {
  assertNoFakeTimers();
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
 * tests rather than inside one callback. Refuses to replace an already
 * installed fake clock, like `withBelemClock`.
 */
export function useBelemClock(isoLocal: string): () => void {
  assertNoFakeTimers();
  vi.useFakeTimers({ now: belemInstant(isoLocal) });
  return () => {
    vi.useRealTimers();
  };
}

/**
 * Throwing (not returning a no-op) matters: a suite that installed its own
 * fake clock for a debounce would otherwise lose its pinned time without any
 * signal that the Belem clock never took effect.
 */
function assertNoFakeTimers(): void {
  if (vi.isFakeTimers()) {
    throw new Error(
      "withBelemClock/useBelemClock: fake timers are already active; refusing to replace the caller's fake clock (call vi.useRealTimers() first)",
    );
  }
}
