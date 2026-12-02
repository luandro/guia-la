/**
 * Simulated network failures for tests.
 *
 * Failure class served: a test that never exercises a real fetch failure
 * (backend down, slow response, hanging load), so the error path ships
 * unverified. `down` rejects the way a real network error does, `slow`
 * resolves through fake timers, and `hang` stays pending until the caller's
 * `AbortSignal` fires — the shape the journey deadline must survive.
 */

export type NetworkFailMode = "down" | "slow" | "hang";

export type NetworkFailOptions = {
  /** `slow`: milliseconds before the response resolves. Default 1000. */
  delayMs?: number;
  /** `slow`: response to resolve with. Default an empty 200. */
  response?: Response;
};

export type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

const DEFAULT_SLOW_DELAY_MS = 1_000;

/** Build a fetch-compatible function that fails in the requested mode. */
export function networkFail(
  mode: NetworkFailMode,
  options: NetworkFailOptions = {},
): FetchLike {
  switch (mode) {
    case "down":
      return () =>
        Promise.reject(
          new TypeError("Failed to fetch (simulated network down)"),
        );
    case "slow":
      return slowFetch(options);
    case "hang":
      return hangingFetch;
    default:
      throw new Error(
        `networkFail: unknown mode "${String(mode)}" (available: down, slow, hang)`,
      );
  }
}

/**
 * Replace `globalThis.fetch` with a failing implementation until `restore()`
 * is called (idempotent). Keeps the original function so a suite can put it
 * back exactly, even after a test throws.
 */
export function installNetworkFail(
  mode: NetworkFailMode,
  options: NetworkFailOptions = {},
): { fetch: FetchLike; restore: () => void } {
  const original = globalThis.fetch;
  const fetchImpl = networkFail(mode, options);
  globalThis.fetch = fetchImpl as typeof globalThis.fetch;
  let restored = false;
  return {
    fetch: fetchImpl,
    restore: () => {
      if (restored) return;
      restored = true;
      globalThis.fetch = original;
    },
  };
}

function slowFetch(options: NetworkFailOptions): FetchLike {
  const delayMs = options.delayMs ?? DEFAULT_SLOW_DELAY_MS;
  const response = options.response ?? new Response(null, { status: 200 });
  return (_input, init) =>
    new Promise<Response>((resolve, reject) => {
      const signal = init?.signal;
      if (signal?.aborted) {
        reject(abortError());
        return;
      }
      const onAbort = () => {
        clearTimeout(timer);
        reject(abortError());
      };
      // setTimeout (not a scheduler abstraction) so Vitest fake timers
      // advance it with advanceTimersByTime/Async.
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        resolve(response);
      }, delayMs);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
}

const hangingFetch: FetchLike = (_input, init) =>
  new Promise<Response>((_resolve, reject) => {
    const signal = init?.signal;
    // No signal: the request never settles, like a server that accepted the
    // connection and stopped answering.
    if (!signal) return;
    if (signal.aborted) {
      reject(abortError());
      return;
    }
    signal.addEventListener("abort", () => reject(abortError()), {
      once: true,
    });
  });

function abortError(): DOMException {
  return new DOMException("The operation was aborted.", "AbortError");
}
