import { destinationParamsSchema } from "@guia-la/contracts";
import type { Context, MiddlewareHandler } from "hono";
import { routePath } from "hono/route";

import type { ApiEnv } from "../app";
import type { AccessConfig } from "../auth/access-config";
import { verifyAccessJwt } from "../auth/access-jwt";
import type { KeySource, WaitUntil } from "../auth/jwks";
import { KeysUnavailable } from "../auth/jwks";
import { repoOf } from "../context";
import { errorResponse } from "./error";

export type EditorRole = "editor" | "admin";

/** Who is calling: set by requireRole, read through context.principalOf. */
export interface Principal {
  readonly email: string;
  readonly destinationSlug: string;
  readonly role: EditorRole;
  /** The editor_roles.id of the grant: pseudonymous, linkable to the email. */
  readonly roleId: string;
}

/** What the Worker entry builds from the Access bindings. */
export interface AuthOptions {
  readonly config: AccessConfig;
  readonly keys: KeySource;
}

/** The only credential an admin route reads; never a cookie, never Authorization. */
const TOKEN_HEADER = "cf-access-jwt-assertion";

/** The email accessAuth verified, until requireRole turns it into a principal. */
const authenticated = new WeakMap<Context<ApiEnv>, string>();
/**
 * The principal, once a role was found. A WeakMap on purpose: it is not a
 * request variable, so `c.set("principal", ...)` does not typecheck and a
 * handler has no way to change who is calling.
 */
const principals = new WeakMap<Context<ApiEnv>, Readonly<Principal>>();

/** The principal requireRole set for this request; throws (a 500) when none is set. */
export function principalOf(c: Context<ApiEnv>): Readonly<Principal> {
  const principal = principals.get(c);
  if (principal === undefined) {
    throw new Error("no principal for this request: requireRole did not run");
  }
  return principal;
}

/**
 * The email accessAuth verified for this request, before requireRole turns it
 * into a principal. The rate limit keys on it; handlers should read
 * principalOf instead.
 */
export function authenticatedEmailOf(c: Context<ApiEnv>): string | undefined {
  return authenticated.get(c);
}

/** An admin satisfies a route that asks for an editor; not the other way round. */
const granted = (role: EditorRole, required: EditorRole): boolean =>
  required === "editor" || role === "admin";

/**
 * The Worker's waitUntil for this request, when there is one. A keyset
 * refresh is handed to it so the fetch outlives the request that started it.
 * Hono throws on a context that has no ExecutionContext (a request made
 * without one, outside a Worker): there is then nothing to hand work to.
 */
function waitUntilOf(c: Context<ApiEnv>): WaitUntil | undefined {
  try {
    return c.executionCtx.waitUntil.bind(c.executionCtx);
  } catch {
    return undefined;
  }
}

/**
 * Why this request was refused, or null once its token is verified. A keyset
 * that cannot be read is a refusal like any other; anything else that throws
 * is a fault and is left to the error handlers.
 */
async function refusal(
  token: string,
  opts: AuthOptions,
  c: Context<ApiEnv>,
): Promise<string | null> {
  try {
    const result = await verifyAccessJwt(
      token,
      opts.config,
      opts.keys,
      c.get("now")().getTime(),
      waitUntilOf(c),
    );
    if (!result.ok) return result.reason;
    authenticated.set(c, result.email);
    return null;
  } catch (err) {
    if (err instanceof KeysUnavailable) return "keys_unavailable";
    throw err;
  }
}

/**
 * Verifies the Access token of a /v1/admin request. Absent options mean no
 * Access configuration: every request is refused. Every refusal is the same
 * 401 envelope; only the log says which check failed.
 */
export function accessAuth(
  opts: AuthOptions | undefined,
): MiddlewareHandler<ApiEnv> {
  return async (c, next) => {
    const requestId = c.get("requestId");
    const token = c.req.header(TOKEN_HEADER);
    const reason =
      opts === undefined
        ? "config_missing"
        : token === undefined
          ? "token_missing"
          : await refusal(token, opts, c);
    if (reason !== null) {
      console.error("access denied", {
        category: "auth_failed",
        reason,
        requestId,
      });
      c.res = errorResponse(401, "unauthorized", requestId);
      return;
    }
    await next();
  };
}

/**
 * The role a protected route needs, looked up for the destination in its
 * `:slug` path parameter and for the verified email, nowhere else. A slug no
 * editor has a role for, a destination that does not exist and an email
 * without any role are all the same 403.
 */
export function requireRole(role: EditorRole): MiddlewareHandler<ApiEnv> {
  return async (c, next) => {
    const email = authenticated.get(c);
    if (email === undefined) {
      throw new Error(
        "requireRole without accessAuth: nobody is authenticated",
      );
    }
    const requestId = c.get("requestId");
    const params = destinationParamsSchema.safeParse({
      slug: c.req.param("slug"),
    });
    if (!params.success) {
      c.res = errorResponse(400, "bad_request", requestId);
      return;
    }
    const { slug } = params.data;
    const editor = await repoOf(c).resolveEditorRoleFor(email, slug);
    if (editor === null || !granted(editor.role, role)) {
      // The route pattern, never the requested path; the slug, never the email.
      console.error("access denied", {
        category: "auth_forbidden",
        requestId,
        route: routePath(c),
        destination: slug,
      });
      c.res = errorResponse(403, "forbidden", requestId);
      return;
    }
    principals.set(
      c,
      Object.freeze({
        email,
        destinationSlug: slug,
        role: editor.role,
        roleId: editor.roleId,
      }),
    );
    await next();
  };
}
