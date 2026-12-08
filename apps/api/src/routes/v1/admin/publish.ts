// Publish state writes under /v1/admin (07-6b): a place goes live or comes
// back to draft. The transition is one audited batch with a version guard; an
// editor may change the state of their own place, an admin any place.
import { OPERATIONS } from "@guia-la/contracts";
import type { Locale } from "@guia-la/core";
import { Hono } from "hono";
import type { Context } from "hono";
import { routePath } from "hono/route";

import type { ApiEnv } from "../../../app";
import { principalOf } from "../../../context";
import { fail } from "../../../envelope";
import { hasDefaultEntry } from "../../../locale";
import { requireRole } from "../../../middleware/auth";
import { cache } from "../../../middleware/cache";
import { parseQuery } from "../../../query";
import { readJsonBody } from "../../../body";
import {
  actorOf,
  answerPlace,
  jsonWrite,
  metaOf,
  presentPlace,
  scopeFor,
} from "./shared";

/**
 * A place may be published only with provenance and default-locale content:
 * the API falls back to that locale (D-14), and a row without it has nothing
 * to serve. The columns are NOT NULL, but a row written outside the API can
 * still hold blank text (the CHECKs trim spaces, so only a blank one fails).
 */
function publishable(
  row: { content: unknown; source: string; license: string; checkedAt: Date },
  defaultLocale: Locale,
): boolean {
  return (
    hasDefaultEntry(row.content, defaultLocale) &&
    row.source.trim() !== "" &&
    row.license.trim() !== "" &&
    row.checkedAt.getTime() > 0
  );
}

/** The same 403 log as requireRole, for a role that is not the place's creator's. */
function denyOwnership(c: Context<ApiEnv>, destination: string): Response {
  console.error("access denied", {
    category: "auth_forbidden",
    requestId: c.get("requestId"),
    route: routePath(c),
    destination,
  });
  return fail(c, 403, "forbidden");
}

async function handle(
  action: "publish" | "unpublish",
  c: Context<ApiEnv>,
  slug: string,
  placeIdParam: string,
): Promise<Response> {
  const operation =
    action === "publish"
      ? OPERATIONS.publishAdminPlace
      : OPERATIONS.unpublishAdminPlace;
  const scope = await scopeFor(c, slug);
  const body = await readJsonBody(c);
  if (!body.ok) return fail(c, 400, "bad_request");
  const parsed = operation.body.safeParse(body.value);
  if (!parsed.success) return fail(c, 400, "bad_request");
  const placeId = placeIdParam.toLowerCase();
  // Another destination's id is the same 404 as a missing one.
  const stored = await scope.repo.places.byId(placeId);
  if (stored === null || presentPlace(stored) === null) {
    return fail(c, 404, "not_found");
  }
  const principal = principalOf(c);
  // Spec req. 6: an editor may change the publish state of their own place
  // only; an admin of the destination may change any.
  if (principal.role !== "admin" && stored.createdBy !== principal.roleId) {
    return denyOwnership(c, scope.destination.slug);
  }
  const expected = action === "publish" ? "draft" : "published";
  if (stored.status !== expected) return fail(c, 409, "conflict");
  if (
    action === "publish" &&
    !publishable(stored, scope.destination.defaultLocale)
  ) {
    return fail(c, 422, "unprocessable");
  }
  const actor = actorOf(c);
  const result =
    action === "publish"
      ? await scope.repo.places.publish(placeId, parsed.data.version, actor)
      : await scope.repo.places.unpublish(placeId, parsed.data.version, actor);
  return answerPlace(c, result, metaOf(scope));
}

export function adminPublishRoutes() {
  const r = new Hono<ApiEnv>();
  const route = cache("private-no-store");

  r.post(
    "/destinations/:slug/places/:placeId/publish",
    route,
    requireRole("editor"),
    jsonWrite,
    async (c) => {
      const params = OPERATIONS.publishAdminPlace.params.safeParse(
        c.req.param(),
      );
      if (!params.success) return fail(c, 400, "bad_request");
      const query = parseQuery(c, OPERATIONS.publishAdminPlace.query);
      if (query === null || !query.ok) return fail(c, 400, "bad_request");
      return handle("publish", c, params.data.slug, params.data.placeId);
    },
  );
  r.post(
    "/destinations/:slug/places/:placeId/unpublish",
    route,
    requireRole("editor"),
    jsonWrite,
    async (c) => {
      const params = OPERATIONS.unpublishAdminPlace.params.safeParse(
        c.req.param(),
      );
      if (!params.success) return fail(c, 400, "bad_request");
      const query = parseQuery(c, OPERATIONS.unpublishAdminPlace.query);
      if (query === null || !query.ok) return fail(c, 400, "bad_request");
      return handle("unpublish", c, params.data.slug, params.data.placeId);
    },
  );
  return r;
}
