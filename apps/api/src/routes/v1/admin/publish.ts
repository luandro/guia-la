// Publish state writes under /v1/admin (07-6b): a place goes live or comes
// back to draft. The transition is one audited batch with a version guard; an
// editor may change the state of their own place, an admin any place.
import { isBlank } from "@guia-la/core";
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
 * to serve. The default-locale entry must be complete, its name and summary
 * must carry text (all Unicode whitespace trimmed), it must not be a machine
 * translation, source and license must carry text, and checked_at may not be
 * in the future of the injected clock. The columns are NOT NULL, but a row
 * written outside the API can still hold blank text.
 */
function publishable(
  row: { content: unknown; source: string; license: string; checkedAt: Date },
  defaultLocale: Locale,
  now: Date,
): boolean {
  if (!hasDefaultEntry(row.content, defaultLocale)) return false;
  const entry = (
    row.content as Record<
      string,
      { name: string; summary: string; machineTranslated: boolean }
    >
  )[defaultLocale];
  if (entry === undefined) return false;
  return (
    !isBlank(entry.name) &&
    !isBlank(entry.summary) &&
    entry.machineTranslated === false &&
    !isBlank(row.source) &&
    !isBlank(row.license) &&
    row.checkedAt.getTime() <= now.getTime()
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
  const version = parsed.data.version;
  const placeId = placeIdParam.toLowerCase();
  // Another destination's id is the same 404 as a missing one.
  const stored = await scope.repo.places.byId(placeId);
  if (stored === null) return fail(c, 404, "not_found");
  const presented = presentPlace(stored);
  // Unpublish has no precondition of its own: a row the answer cannot present
  // is the same 404 as on GET, answered before ownership and version
  // (07-6b round 3). Publish keeps version, then eligibility, then this 404.
  if (action === "unpublish" && presented === null) {
    return fail(c, 404, "not_found");
  }
  const principal = principalOf(c);
  // Spec req. 6: an editor may change the publish state of their own place
  // only; an admin of the destination may change any. A NULL created_by is
  // nobody's.
  if (principal.role !== "admin" && stored.createdBy !== principal.roleId) {
    return denyOwnership(c, scope.destination.slug);
  }
  // The version the body holds is the row this request reasons about: a
  // different stored version is answered before any precondition is checked.
  if (stored.version !== version) return fail(c, 409, "conflict");
  const target = action === "publish" ? "published" : "draft";
  // Already there at this version: a 200 no-op, with no write, no audit row
  // and no version bump (07-6b round 1). A row the answer cannot present is
  // the same 404 as on GET, never a 500 from the no-op (round 2).
  if (stored.status === target) {
    if (presented === null) return fail(c, 404, "not_found");
    return answerPlace(
      c,
      { ok: true, row: stored, changed: [] },
      metaOf(scope),
    );
  }
  // Publish only: a draft must be publishable. Unpublish has no 422. The
  // precondition runs before presentability, so an incomplete draft is 422
  // even when its row would also fail the response contract.
  if (
    action === "publish" &&
    !publishable(stored, scope.destination.defaultLocale, c.get("now")())
  ) {
    return fail(c, 422, "unprocessable");
  }
  // A stored row the answer cannot present is the same 404 as on GET, and is
  // refused before anything is written.
  if (presented === null) return fail(c, 404, "not_found");
  const actor = actorOf(c);
  const result =
    action === "publish"
      ? await scope.repo.places.publish(placeId, version, actor)
      : await scope.repo.places.unpublish(placeId, version, actor);
  // A zero-row UPDATE can answer a no-op with a row another writer stored
  // outside the API: it is the same 404 as the read above, never a 500.
  if (
    result.ok &&
    result.changed.length === 0 &&
    presentPlace(result.row) === null
  ) {
    return fail(c, 404, "not_found");
  }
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
