// The JSON body of a write route, read under a hard cap.
import type { Context } from "hono";

import type { ApiEnv } from "./app";

/** The most a write body may weigh. */
export const MAX_BODY_BYTES = 32 * 1024;

/** The reasons a write body is refused before it is parsed against its schema. */
export type BodyRefusal = "too_large" | "not_json";

/**
 * Whether a Content-Type is `application/json`. Parameters are allowed
 * (`; charset=utf-8`); any other type, the profile types included, is not:
 * a form post can never pass for a write.
 */
export function isJsonContentType(value: string | undefined): boolean {
  if (value === undefined) return false;
  const [type] = value.split(";");
  return type !== undefined && type.trim().toLowerCase() === "application/json";
}

/**
 * The parsed JSON body, or the reason it was refused: a body over
 * MAX_BODY_BYTES, text that is not JSON, or no body at all. The cap is
 * enforced twice: on Content-Length when the request states it, and by
 * counting what is read, so a header that lies or is absent cannot buffer
 * more than the cap and one chunk before the request is refused.
 */
export async function readJsonBody(
  c: Context<ApiEnv>,
): Promise<{ ok: true; value: unknown } | { ok: false; reason: BodyRefusal }> {
  const declared = c.req.header("content-length")?.trim();
  if (declared !== undefined && /^\d+$/.test(declared)) {
    if (Number(declared) > MAX_BODY_BYTES)
      return { ok: false, reason: "too_large" };
  }
  const reader = c.req.raw.body?.getReader();
  if (reader === undefined) return { ok: false, reason: "not_json" };
  const decoder = new TextDecoder();
  let text = "";
  let read = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    read += value.byteLength;
    if (read > MAX_BODY_BYTES) {
      await reader.cancel();
      return { ok: false, reason: "too_large" };
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  if (text.trim() === "") return { ok: false, reason: "not_json" };
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, reason: "not_json" };
  }
}
