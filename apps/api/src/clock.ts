import type { Context } from "hono";

import type { ApiEnv } from "./app";

/** The injected clock: a function, so tests pass a fixed instant. */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();

/**
 * The instant a request is answered at: the optional ?at= (already validated
 * as an ISO instant with an offset) or else the injected clock. Never the
 * device clock and never a UTC date key.
 */
export function requestInstant(c: Context<ApiEnv>, at?: string): Date {
  return at === undefined ? c.get("now")() : new Date(at);
}
