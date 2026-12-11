// TEST-ONLY: hand-fired timers and reply doubles for the 07-5 key source
// (apps/api/src/auth/jwks.ts). A caller that waits for a refresh arms a
// deadline; a test fires it by hand, so a deadline never sleeps and never
// fires early.

/** How long a caller waits for a refresh: the 3 s fetch timeout and a second. */
export const WAIT = 4000;

/** The timers the key source arms a deadline on: the shape of its option. */
interface Timers {
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** The timers as options: spread into the key source's options. */
export interface HandTimers {
  readonly timers: Timers;
}

/** Hand-fired deadlines: what was asked for, and what is still armed. */
export interface Deadlines extends HandTimers {
  /** What each waiting caller armed, in milliseconds, in call order. */
  readonly asked: readonly number[];
  /** The deadlines armed and not yet fired or cleared. */
  readonly armed: number;
  /** Fires every armed deadline. */
  fire(): void;
}

export function deadlines(): Deadlines {
  const asked: number[] = [];
  const armed = new Set<() => void>();
  return {
    asked,
    timers: {
      setTimeout(callback, ms) {
        asked.push(ms);
        armed.add(callback);
        return callback;
      },
      clearTimeout(handle) {
        armed.delete(handle as () => void);
      },
    },
    get armed() {
      return armed.size;
    },
    fire() {
      const due = [...armed];
      armed.clear();
      for (const callback of due) callback();
    },
  };
}

/** A reply that never comes: a transport that ignores its abort signal. */
export function hangs(): Promise<Response> {
  return new Promise<Response>(() => {});
}

/**
 * The response as another transport reports it: each field of `fields` then
 * reads as given. A Response built by hand reports no URL at all, and only
 * the network can set its status to 0.
 */
export function reported(
  res: Response,
  fields: Record<string, unknown>,
): Response {
  for (const [name, value] of Object.entries(fields)) {
    Object.defineProperty(res, name, { value, configurable: true });
  }
  return res;
}
