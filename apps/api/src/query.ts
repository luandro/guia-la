import type { Context } from "hono";

import type { ApiEnv } from "./app";

/**
 * The query string as one value per key. A repeated key keeps all values as
 * an array, which no schema accepts: ambiguous input is a 400, never a pick.
 */
export function queryObject(c: Context<ApiEnv>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, values] of Object.entries(c.req.queries())) {
    out[key] = values.length === 1 ? values[0] : values;
  }
  return out;
}
