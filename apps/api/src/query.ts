import type { Context } from "hono";
import type { z } from "zod";

import type { ApiEnv } from "./app";

const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Validates the query string against a strict schema. One value per key; a
 * repeated key stays an array, which no schema accepts: ambiguous input is a
 * 400, never a pick. Built with fromEntries (own properties only, so
 * __proto__ cannot set a prototype) and the prototype-shaped keys are
 * rejected outright.
 */
export function parseQuery<S extends z.ZodType>(
  c: Context<ApiEnv>,
  schema: S,
): { ok: true; data: z.infer<S> } | { ok: false; error: z.ZodError } | null {
  const entries = Object.entries(c.req.queries());
  if (entries.some(([key]) => FORBIDDEN.has(key))) return null;
  const query = Object.fromEntries(
    entries.map(([key, values]) => [
      key,
      values.length === 1 ? values[0] : values,
    ]),
  );
  const parsed = schema.safeParse(query);
  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, error: parsed.error as z.ZodError };
}
