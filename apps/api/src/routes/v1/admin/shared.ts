// The guards every editor write route shares (07-6a, 07-6b): a JSON-only,
// never-cross-site body; the destination scope of the path; the actor a write
// is audited as (role, grant id, route pattern, injected instant); and the
// envelope's own destination metadata.
import type { WriteActor } from "@guia-la/db";
import type { Context, MiddlewareHandler } from "hono";
import { routePath } from "hono/route";

import type { ApiEnv } from "../../../app";
import { isJsonContentType } from "../../../body";
import { principalOf, scopeOf } from "../../../context";
import type { Scope } from "../../../context";
import { fail } from "../../../envelope";

/**
 * A write is refused when the browser says the request is cross-site, and
 * takes JSON only: a form post, which no CORS preflight guards, can never look
 * like one. Both run after requireRole, so a caller without a token or without
 * a role learns nothing from them, and before the body is read.
 */
export const jsonWrite: MiddlewareHandler<ApiEnv> = async (c, next) => {
  if (c.req.header("sec-fetch-site")?.trim().toLowerCase() === "cross-site") {
    // The route pattern, never the requested path.
    console.error("write refused", {
      category: "cross_site",
      requestId: c.get("requestId"),
      route: routePath(c),
    });
    return fail(c, 403, "forbidden");
  }
  if (!isJsonContentType(c.req.header("content-type"))) {
    return fail(c, 400, "bad_request");
  }
  await next();
};

/**
 * The destination of the path. requireRole already found the caller a role in
 * it, so a destination that cannot be read here is a fault, not a miss.
 */
export async function scopeFor(
  c: Context<ApiEnv>,
  slug: string,
): Promise<Scope> {
  const scope = await scopeOf(c, slug);
  if (scope === null) {
    throw new Error("the destination of a granted role is missing");
  }
  return scope;
}

/** The write's actor: the role requireRole found, its grant id, the route pattern and the injected instant. Never the email. */
export function actorOf(c: Context<ApiEnv>): WriteActor {
  const principal = principalOf(c);
  return {
    role: principal.role,
    actorId: principal.roleId,
    route: `${c.req.method} ${routePath(c)}`,
    at: c.get("now")(),
  };
}

/**
 * Where an answer comes from: the destination in the path. meta.locale is its
 * default; content is returned as stored, so no fallback applies.
 */
export const metaOf = (scope: Scope) => ({
  destination: scope.destination.slug,
  locale: scope.destination.defaultLocale,
  source: "d1",
});
