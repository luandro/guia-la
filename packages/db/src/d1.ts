import { drizzle } from "drizzle-orm/d1";

/**
 * Structural stand-in for the D1 binding: the Cloudflare type never leaves
 * packages/db. Both Cloudflare's D1Database and the node:sqlite stand-in fit.
 */
export interface D1Like {
  prepare(sql: string): unknown;
  batch(statements: never[]): Promise<unknown>;
}

/** INTERNAL: the only place a handle becomes a Drizzle client. */
export const orm = (db: D1Like) => drizzle(db as never);
export type Orm = ReturnType<typeof orm>;

const bad = (what: string) => new RangeError("invalid " + what);

/** A bounded non-empty string (ids, slugs, names): checked before any query. */
export function str(value: unknown, what: string, max = 200): string {
  if (typeof value !== "string" || value.length < 1 || value.length > max) {
    throw bad(what);
  }
  return value;
}

/** A finite safe integer in [min, max]: NaN and Infinity never reach a bind. */
export function int(value: unknown, what: string, min: number, max: number) {
  if (!Number.isSafeInteger(value)) throw bad(what);
  const n = value as number;
  if (n < min || n > max) throw bad(what);
  return n;
}

/** The message of an error or of what it wraps (a driver wraps the database's). */
export function errorText(error: unknown): string {
  let text = "";
  for (
    let depth = 0;
    error !== null && typeof error === "object" && depth < 5;
    depth++
  ) {
    text += ` ${(error as { message?: unknown }).message} `;
    error = (error as { cause?: unknown }).cause;
  }
  return text;
}
