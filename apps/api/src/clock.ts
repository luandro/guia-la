import type { Context } from "hono";

import type { ApiEnv } from "./app";

/** The injected clock: a function, so tests pass a fixed instant. */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();

/**
 * The instant a request is answered at: the injected clock, read when called.
 * A route that reads rows calls this AFTER the reads, so its answer and its
 * freshness describe the moment of the response. Never the device clock and
 * never a UTC date key; the request cannot choose the instant.
 */
export const instantOf = (c: Context<ApiEnv>): Date => c.get("now")();
