// The JSON body of a write route, read under a hard cap.
import type { Context } from "hono";

import type { ApiEnv } from "./app";

/** The most a write body may weigh. */
export const MAX_BODY_BYTES = 32 * 1024;

/** The reasons a write body is refused before it is parsed against its schema. */
export type BodyRefusal = "too_large" | "not_json";

// RED (07-6a): fail-closed stubs. No content type is JSON and no body is
// read until the reader is built; test/body.test.ts is its specification.

/** Whether a Content-Type is `application/json` (any parameters allowed). */
export function isJsonContentType(value: string | undefined): boolean {
  void value;
  return false;
}

/** The parsed JSON body, or the reason it was refused. */
export async function readJsonBody(
  c: Context<ApiEnv>,
): Promise<{ ok: true; value: unknown } | { ok: false; reason: BodyRefusal }> {
  void c;
  return { ok: false, reason: "not_json" };
}
