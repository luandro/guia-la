import type { ErrorCode } from "@guia-la/contracts";
import type { Hono } from "hono";
import { HTTPException } from "hono/http-exception";

import type { ApiEnv } from "../app";

const BY_STATUS: Record<number, ErrorCode> = {
  400: "bad_request",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  405: "method_not_allowed",
  409: "conflict",
  422: "unprocessable",
  429: "rate_limited",
};
// Fixed developer text: never taken from a thrown error.
const MESSAGE: Record<ErrorCode, string> = {
  bad_request: "The request is invalid.",
  unauthorized: "Authentication is required.",
  forbidden: "Access is denied.",
  not_found: "The resource was not found.",
  method_not_allowed: "The method is not allowed for this path.",
  conflict: "The request conflicts with the current state.",
  unprocessable: "The request cannot be processed.",
  unsupported_locale: "The locale is not supported.",
  rate_limited: "Too many requests.",
  internal_error: "An internal error occurred.",
};

export function errorResponse(
  status: number,
  code: ErrorCode,
  requestId: string,
  headers: Record<string, string> = {},
): Response {
  return new Response(
    JSON.stringify({
      error: { code, reason: code, message: MESSAGE[code], requestId },
    }),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=UTF-8",
        "Cache-Control": "no-store",
        "X-Request-Id": requestId,
        ...headers,
      },
    },
  );
}

/** For the Worker entry, before any app context exists. */
export const internalErrorResponse = (): Response =>
  errorResponse(500, "internal_error", crypto.randomUUID());

const pathPattern = (p: string) =>
  new RegExp(
    "^" +
      p
        .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
        .replace(/:[A-Za-z0-9_]+/g, "[^/]+")
        .replace(/\*/g, ".*") +
      "/?$",
  );

/** onError and notFound: envelopes only, never the thrown message or stack. */
export function installErrorHandlers(app: Hono<ApiEnv>) {
  app.onError((err, c) => {
    const id = c.get("requestId") ?? crypto.randomUUID();
    const status = err instanceof HTTPException ? err.status : 500;
    const code = BY_STATUS[status] ?? "internal_error";
    // The error name only: its message may hold SQL or a secret.
    console.error("request failed", { requestId: id, name: err?.name });
    return errorResponse(code === "internal_error" ? 500 : status, code, id);
  });
  app.notFound((c) => {
    const id = c.get("requestId") ?? crypto.randomUUID();
    const path = c.req.path;
    const allowed = [
      ...new Set(
        app.routes
          .filter((r) => r.method !== "ALL" && pathPattern(r.path).test(path))
          .map((r) => r.method),
      ),
    ].sort();
    if (allowed.length > 0) {
      return errorResponse(405, "method_not_allowed", id, {
        Allow: allowed.join(", "),
      });
    }
    return errorResponse(404, "not_found", id);
  });
}
