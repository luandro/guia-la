/**
 * Simulated network failures for tests.
 *
 * Failure class served: a test that never exercises a real fetch failure
 * (backend down, slow response, hanging load), so the error path ships
 * unverified. `down` rejects the way a real network error does, `slow`
 * resolves through fake timers, and `hang` stays pending until the caller's
 * `AbortSignal` fires — the shape the journey deadline must survive.
 *
 * Abort semantics follow native fetch: the signal comes from `init.signal`
 * when that property is present and non-null, otherwise from the `signal` of a
 * `Request` input; `init.signal: null` means "no signal" and suppresses the
 * request's signal; a pre-aborted signal rejects in every mode; and the
 * rejection carries `signal.reason` verbatim (an `AbortError` DOMException
 * when the caller aborted without one, `null` when it aborted with `null`).
 */

export type NetworkFailMode = "down" | "slow" | "hang";

export type NetworkFailOptions = {
  /** `slow`: milliseconds before the response resolves. Default 1000. */
  delayMs?: number;
  /**
   * `slow`: response for each invocation. A `Response` is used as a template
   * and cloned per call (never consumed, so retries get their own body); a
   * factory is called per call. Default an empty 200.
   */
  response?: Response | (() => Response);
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
      return (input, init) => {
        const signal = effectiveSignal(input, init);
        if (signal?.aborted) {
          return Promise.reject(abortReason(signal));
        }
        return Promise.reject(
          new TypeError("Failed to fetch (simulated network down)"),
        );
      };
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
  const template = options.response;
  return (input, init) =>
    new Promise<Response>((resolve, reject) => {
      const signal = effectiveSignal(input, init);
      if (signal?.aborted) {
        reject(abortReason(signal));
        return;
      }
      const onAbort = () => {
        clearTimeout(timer);
        reject(abortReason(signal as AbortSignal));
      };
      // setTimeout (not a scheduler abstraction) so Vitest fake timers
      // advance it with advanceTimersByTime/Async.
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", onAbort);
        try {
          resolve(buildResponse(template));
        } catch (error) {
          reject(error);
        }
      }, delayMs);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
}

const hangingFetch: FetchLike = (input, init) =>
  new Promise<Response>((_resolve, reject) => {
    const signal = effectiveSignal(input, init);
    // No signal: the request never settles, like a server that accepted the
    // connection and stopped answering.
    if (!signal) return;
    if (signal.aborted) {
      reject(abortReason(signal));
      return;
    }
    signal.addEventListener("abort", () => reject(abortReason(signal)), {
      once: true,
    });
  });

/**
 * The signal native fetch would honour. `init.signal` is read exactly once so
 * an accessor sees one read; an explicit `null` means "no signal" and does not
 * fall back to a `Request` input's signal, while an absent (or `undefined`)
 * property does. Only a genuine `Request` contributes a signal: Request
 * detection is realm-independent because `instanceof Request` fails for a DOM
 * implementation from another realm, and duck-typing any object with a
 * `signal` property would wrongly honour a `URL` carrying a `signal` expando.
 */
function effectiveSignal(
  input: RequestInfo | URL,
  init?: RequestInit,
): AbortSignal | undefined {
  const declared = init?.signal;
  if (declared !== undefined) return declared ?? undefined;
  if (isRequest(input)) return input.signal;
  return undefined;
}

/** Realm-independent Request brand check (`[object Request]`). */
function isRequest(input: unknown): input is Request {
  return Object.prototype.toString.call(input) === "[object Request]";
}

/** A fresh, unconsumed response for one invocation. */
function buildResponse(
  template: Response | (() => Response) | undefined,
): Response {
  if (typeof template === "function") return template();
  if (template) return template.clone();
  return new Response(null, { status: 200 });
}

/**
 * Reject with the caller's abort reason, like native fetch. `AbortSignal.reason`
 * already is the exact value given to `abort()`; when the caller passed none,
 * the platform supplies an `AbortError` DOMException itself, so substituting a
 * fresh one would break identity (and would turn `abort(null)` into an error).
 */
function abortReason(signal: AbortSignal): unknown {
  return signal.reason;
}
