import { useCallback, useEffect, useRef, useState } from "react";

/**
 * API reads for widget hosts (spec mvp-cotijuba 4): one read per input,
 * bounded by a deadline, with retry. The api-client cannot cancel a request,
 * so a read that outlives its attempt is dropped here instead: an answer that
 * is late, or belongs to a previous attempt or input, never reaches the
 * screen.
 *
 * A read starts from an effect, never during render. A static export runs no
 * effects, so the exported HTML holds the loading state and makes no network
 * call (spec mvp-cotijuba 6).
 */

/** Loading deadline for one read: after this long, loading becomes an error with retry. */
export const API_READ_DEADLINE_MS = 5_000;

/**
 * - `timeout`: the read had not settled at API_READ_DEADLINE_MS.
 * - `failed`: the read rejected. `message` is developer-English (the API's
 *   own reason or the client's "network error") for logs; a screen shows a
 *   catalog string (D-14), never this text.
 * - `unavailable`: the build has no API address, because APP_API_URL is unset
 *   on native (spec mvp-cotijuba 3).
 */
export type ApiReadError =
  | { kind: "timeout" }
  | { kind: "failed"; message: string }
  | { kind: "unavailable" };

export type ApiReadState<T> =
  | { status: "loading" }
  | { status: "loaded"; data: T }
  | { status: "error"; error: ApiReadError };

/** One read. It rejects when the read fails; a failed `ApiResult` becomes a rejection before this. */
export type ApiReadReader<T> = () => Promise<T>;

/**
 * One bounded read attempt (extracted from the hook, like
 * startJourneyAttempt, so the deadline and cancellation are unit-testable
 * with fake timers). The deadline timer turns a hung read into the timeout
 * error, and only the first outcome settles the attempt. The returned cancel
 * function ends the attempt for an unmount, a retry or a new input.
 */
export function startApiReadAttempt<T>(
  read: ApiReadReader<T>,
  settle: (state: ApiReadState<T>) => void,
): () => void {
  let done = false;
  const finish = (state: ApiReadState<T>) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    settle(state);
  };
  const timer = setTimeout(
    () => finish({ status: "error", error: { kind: "timeout" } }),
    API_READ_DEADLINE_MS,
  );
  // The read starts in a promise continuation: a synchronous throw from it is
  // caught like a rejection, and an attempt cancelled before it begins makes
  // no request at all.
  void Promise.resolve().then(async () => {
    if (done) return;
    try {
      finish({ status: "loaded", data: await read() });
    } catch (error) {
      finish({
        status: "error",
        error: {
          kind: "failed",
          message: error instanceof Error ? error.message : String(error),
        },
      });
    }
  });
  return () => {
    done = true;
    clearTimeout(timer);
  };
}

/** What one (input, attempt) settled to. */
type Settled<T> = { input: string; attempt: number; state: ApiReadState<T> };

/** The state of the current input and attempt; loading until one settles. */
function settledState<T>(
  settled: Settled<T> | null,
  input: string,
  attempt: number,
): ApiReadState<T> {
  if (settled?.input === input && settled.attempt === attempt)
    return settled.state;
  return { status: "loading" };
}

/**
 * Read one value from the API.
 *
 * `input` names everything the read depends on (the locale, an open route):
 * a change starts a new read and the screen is loading at once, so data of a
 * previous input is never shown under a new one. A new `read` function alone
 * starts nothing. `read` is null when the build has no API; the state is then
 * the error state from the first render.
 */
export function useApiRead<T>(
  input: string,
  read: ApiReadReader<T> | null,
): { state: ApiReadState<T>; retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  // The attempt effect keys off `input` and `attempt`, never off the
  // reader's identity: a host may pass a new function on every render.
  const reader = useRef(read);
  useEffect(() => {
    reader.current = read;
  });

  useEffect(() => {
    const current = reader.current;
    if (current === null) return;
    const cancel = startApiReadAttempt(current, (state) => {
      if (state.status === "error") {
        // API messages can contain response text; log only their structured fields.
        // The client writes a lowercase code from the catalog, and status 0
        // for a request that never reached the API.
        const match =
          state.error.kind === "failed"
            ? /^API (0|\d{3}) ([a-z_]{1,64}): .* \(request ([a-zA-Z0-9_-]{1,128})\)$/s.exec(
                state.error.message,
              )
            : null;
        const message = match
          ? `API ${match[1]} ${match[2]} (request ${match[3]})`
          : state.error.kind === "timeout"
            ? "timeout"
            : "read failed";
        console.warn("Could not load API read:", message);
      }
      setSettled({ input, attempt, state });
    });
    // A settlement belongs to this effect run alone. Going back to an earlier
    // input reuses its attempt number, so the old answer would otherwise show
    // again while the new read runs.
    return () => {
      cancel();
      setSettled(null);
    };
  }, [input, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  return {
    state:
      read === null
        ? { status: "error", error: { kind: "unavailable" } }
        : settledState(settled, input, attempt),
    retry,
  };
}
