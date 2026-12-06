import type { Context } from "hono";
// RED stub
export function ok(c: Context, data: unknown) {
  return c.json(data);
}
