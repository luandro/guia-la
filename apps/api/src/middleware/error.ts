import type { ErrorCode } from "@guia-la/contracts";
import type { Hono, MiddlewareHandler } from "hono";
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
      "$",
  );

// Wildcard method ALL entries are middleware, not endpoints (see route-table).
const isMiddleware = (r: { method: string; path: string }) =>
  r.method === "ALL" && r.path.endsWith("/*");

function logUnhandled(requestId: string, err: unknown) {
  // A fixed category and a type tag only: the error's name and message are
  // attacker- or library-controlled and may hold SQL or secrets.
  console.error("request failed", {
    category: "unhandled_error",
    requestId,
    kind: typeof err,
  });
}

/**
 * Hono rethrows anything that is not an Error (a string, an object, null)
 * past onError. This outermost-but-one middleware turns it into the generic
 * 500 envelope.
 */
export const normalizeThrown =
  (): MiddlewareHandler<ApiEnv> => async (c, next) => {
    try {
      await next();
    } catch (err) {
      const id = c.get("requestId") ?? crypto.randomUUID();
      logUnhandled(id, err);
      c.res = errorResponse(500, "internal_error", id);
    }
  };

/** onError and notFound: envelopes only, never the thrown message or stack. */
export function installErrorHandlers(app: Hono<ApiEnv>) {
  app.onError((err, c) => {
    const id = c.get("requestId") ?? crypto.randomUUID();
    if (err instanceof HTTPException && err.status >= 400 && err.status < 500) {
      return errorResponse(
        err.status,
        BY_STATUS[err.status] ?? "bad_request",
        id,
      );
    }
    logUnhandled(id, err);
    return errorResponse(500, "internal_error", id);
  });
  app.notFound((c) => {
    const id = c.get("requestId") ?? crypto.randomUUID();
    const path = c.req.path;
    const method = c.req.method;
    const matching = app.routes.filter(
      (r) => !isMiddleware(r) && pathPattern(r.path).test(path),
    );
    const methods = new Set(matching.map((r) => r.method));
    // 404 unless the path exists and this method (HEAD counts as GET) is not
    // served: a handler calling c.notFound() stays a 404.
    if (
      methods.size === 0 ||
      methods.has("ALL") ||
      methods.has(method) ||
      (method === "HEAD" && methods.has("GET"))
    ) {
      return errorResponse(404, "not_found", id);
    }
    if (methods.has("GET")) methods.add("HEAD");
    return errorResponse(405, "method_not_allowed", id, {
      Allow: [...methods].sort().join(", "),
    });
  });
}
