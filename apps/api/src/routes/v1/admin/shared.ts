// The guards every editor write route shares (07-6a, 07-6b): a JSON-only,
// never-cross-site body; the destination scope of the path; the actor a write
// is audited as (role, grant id, route pattern, injected instant); and the
// envelope's own destination metadata.
import { adminPlaceDataSchema } from "@guia-la/contracts";
import type { AdminPlaceData } from "@guia-la/contracts";
import type {
  PlaceWriteFailure,
  PlaceWriteResult,
  Repository,
  WriteActor,
} from "@guia-la/db";
import type { Context, MiddlewareHandler } from "hono";
import { routePath } from "hono/route";

import type { ApiEnv } from "../../../app";
import { isJsonContentType } from "../../../body";
import { principalOf, scopeOf } from "../../../context";
import type { Scope } from "../../../context";
import { fail, ok } from "../../../envelope";
import type { MetaOptions } from "../../../envelope";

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

type PlaceRow = NonNullable<Awaited<ReturnType<Repository["places"]["byId"]>>>;

/**
 * A stored place as the wire contract has it: null, and logged without
 * values, when the row cannot be served. Only a row written outside the API
 * can be one (the writes validate everything the contract asks). Such a row is
 * left out of a list and is a 404 on its own route, and a write of it is the
 * same 404, answered before anything is written (07-6a round 2).
 */
export function presentPlace(row: PlaceRow): AdminPlaceData | null {
  try {
    const parsed = adminPlaceDataSchema.safeParse({
      id: row.id,
      slug: row.slug,
      category_id: row.categoryId,
      lat: row.lat,
      lng: row.lng,
      content: row.content,
      source: row.source,
      source_url: row.sourceUrl,
      checked_at: row.checkedAt.toISOString(),
      license: row.license,
      status: row.status,
      version: row.version,
    });
    if (parsed.success) return parsed.data;
  } catch {
    // A value the contract cannot even read: dropped like a failing one.
  }
  console.error("response row dropped", {
    category: "contract_violation",
    kind: "admin_place",
  });
  return null;
}

/** What a place write the repository refused answers. */
export function refusedPlace(
  c: Context<ApiEnv>,
  reason: PlaceWriteFailure,
): Response {
  switch (reason) {
    case "not_found":
      return fail(c, 404, "not_found");
    case "not_owner":
      return fail(c, 403, "forbidden");
    case "invalid_source_url":
      return fail(c, 400, "bad_request");
    case "stale":
    case "slug_taken":
    case "wrong_status":
      return fail(c, 409, "conflict");
    case "unknown_category":
      return fail(c, 422, "unprocessable");
  }
}

/**
 * What a place write's answer becomes: the refusal with its status, or the row
 * it wrote. A committed write whose row cannot be presented is a fault (500):
 * the API's own writes always present, and a row that was unservable before
 * the write is already a 404, so this cannot honestly happen.
 */
export function answerPlace(
  c: Context<ApiEnv>,
  result: PlaceWriteResult,
  meta: MetaOptions,
): Response {
  if (!result.ok) return refusedPlace(c, result.reason);
  const place = presentPlace(result.row);
  if (place === null) throw new Error("a committed write cannot be presented");
  return ok(c, place, meta);
}
