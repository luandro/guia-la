import type { Context, MiddlewareHandler } from "hono";

import type { ApiEnv } from "../app";
import type { AccessConfig } from "../auth/access-config";
import type { KeySource } from "../auth/jwks";
import { errorResponse } from "./error";

export type EditorRole = "editor" | "admin";

/** Who is calling: set by requireRole, read through context.principalOf. */
export interface Principal {
  readonly email: string;
  readonly destinationSlug: string;
  readonly role: EditorRole;
}

/** What the Worker entry builds from the Access bindings. */
export interface AuthOptions {
  readonly config: AccessConfig;
  readonly keys: KeySource;
}

// RED (07-5): fail-closed stubs. Nothing is authenticated and nothing is
// authorized until the middleware is built; test/auth/middleware.test.ts is
// its specification.
export function principalOf(c: Context<ApiEnv>): Readonly<Principal> {
  void c;
  throw new Error("not built");
}

export function accessAuth(
  opts: AuthOptions | undefined,
): MiddlewareHandler<ApiEnv> {
  void opts;
  return async (c) => {
    const requestId = c.get("requestId");
    console.error("access denied", {
      category: "auth_failed",
      reason: "not_built",
      requestId,
    });
    c.res = errorResponse(401, "unauthorized", requestId);
  };
}

export function requireRole(role: EditorRole): MiddlewareHandler<ApiEnv> {
  void role;
  return async (c) => {
    c.res = errorResponse(403, "forbidden", c.get("requestId"));
  };
}
