// Editor place routes under /v1/admin (07-6a): the drafts of the path's
// destination, and the writes on a place. The token check is the one of the
// /v1/admin app these are mounted in; every route here also needs a role for
// that destination, and a write is JSON only and never cross-site.
import {
  OPERATIONS,
  adminPlaceCreateBody,
  adminPlaceUpdateBody,
} from "@guia-la/contracts";
import type {
  AdminPlaceCreateInput,
  AdminPlaceData,
  AdminPlaceUpdateInput,
} from "@guia-la/contracts";
import { UI_LOCALES } from "@guia-la/core";
import type { PlaceCreateInput, PlacePatch } from "@guia-la/db";
import type { Context } from "hono";
import { Hono } from "hono";
import { routePath } from "hono/route";

import type { ApiEnv } from "../../../app";
import { decodeBase64Url, encodeBase64Url } from "../../../auth/base64url";
import { readJsonBody } from "../../../body";
import { fail, ok } from "../../../envelope";
import { requireRole } from "../../../middleware/auth";
import { cache } from "../../../middleware/cache";
import { parseQuery } from "../../../query";
import {
  actorOf,
  answerPlace,
  jsonWrite,
  metaOf,
  presentPlace,
  scopeFor,
} from "./shared";

/**
 * The id bound a cursor carries: 200 characters, at most 600 bytes in UTF-8
 * (the contract caps the cursor at 800 base64url characters). places.id is
 * TEXT PRIMARY KEY with no CHECK (packages/db/src/schema/places.ts), so the
 * database stores any text; the route's bound is then the one both ends use.
 * A cursor is only written for an id inside it and only read back inside it.
 */
const ID_MAX_CHARS = 200;
const ID_MAX_BYTES = 600;

/**
 * The cursor of the draft list (07-6a round 2): opaque to the client. It is
 * the base64url of the id of the last row a page read, so a client neither
 * builds one nor reads an id out of it, and the server stays free to change
 * what it holds. It is no credential: it only positions a read the caller's
 * role already permits, and the text it names is checked before a query.
 *
 * A row outside the id bound has no cursor the next request could read back
 * (round 3): the route fails closed, logged, instead of paging on one.
 */
export function cursorOf(c: Context<ApiEnv>, id: string): string {
  const bytes = new TextEncoder().encode(id);
  // The empty id is the lower bound: SQLite accepts it, and a cursor naming
  // it would be "" - which idOfCursor rejects, so the next page could never
  // be read (round 4).
  if (
    id.length === 0 ||
    id.length > ID_MAX_CHARS ||
    bytes.length > ID_MAX_BYTES
  ) {
    console.error("cursor refused", {
      category: "contract_violation",
      kind: "place_id",
      requestId: c.get("requestId"),
      route: routePath(c),
    });
    throw new Error("a stored place id is outside the cursor bound");
  }
  return encodeBase64Url(bytes);
}

/** The id a cursor names, or null when the text is none this route wrote. */
export function idOfCursor(cursor: string): string | null {
  const bytes = decodeBase64Url(cursor);
  if (bytes === null || bytes.length === 0 || bytes.length > ID_MAX_BYTES) {
    return null;
  }
  try {
    // ignoreBOM: a leading U+FEFF belongs to the id, it is not a byte-order
    // mark to strip, or the id would not round-trip (round 3).
    const id = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    return id.length >= 1 && id.length <= ID_MAX_CHARS ? id : null;
  } catch {
    // Not UTF-8 text.
    return null;
  }
}

/** The wire body as the repository takes it: the names it stores, the instant as a Date. */
function toInput(body: AdminPlaceCreateInput): PlaceCreateInput {
  return {
    slug: body.slug,
    categoryId: body.category_id,
    lat: body.lat,
    lng: body.lng,
    content: body.content,
    source: body.source,
    sourceUrl: body.source_url,
    checkedAt: new Date(body.checked_at),
    license: body.license,
  };
}

/** Only the fields the patch sent; the version is the guard, never a field. */
function toPatch(body: AdminPlaceUpdateInput): PlacePatch {
  const patch: PlacePatch = {};
  if (body.slug !== undefined) patch.slug = body.slug;
  if (body.category_id !== undefined) patch.categoryId = body.category_id;
  if (body.lat !== undefined) patch.lat = body.lat;
  if (body.lng !== undefined) patch.lng = body.lng;
  if (body.content !== undefined) patch.content = body.content;
  if (body.source !== undefined) patch.source = body.source;
  if (body.source_url !== undefined) patch.sourceUrl = body.source_url;
  if (body.checked_at !== undefined) {
    patch.checkedAt = new Date(body.checked_at);
  }
  if (body.license !== undefined) patch.license = body.license;
  return patch;
}

export function adminPlaceRoutes() {
  const r = new Hono<ApiEnv>();
  const route = cache("private-no-store");

  r.get(
    "/destinations/:slug/places",
    route,
    requireRole("editor"),
    async (c) => {
      const params = OPERATIONS.listAdminPlaces.params.safeParse(c.req.param());
      if (!params.success) return fail(c, 400, "bad_request");
      const query = parseQuery(c, OPERATIONS.listAdminPlaces.query);
      if (query === null || !query.ok) return fail(c, 400, "bad_request");
      const scope = await scopeFor(c, params.data.slug);
      const limit = query.data.limit ?? 50;
      // The cursor is opaque text; the id it names is read here and nowhere else.
      let after: string | undefined;
      if (query.data.cursor === undefined) {
        after = undefined;
      } else {
        const id = idOfCursor(query.data.cursor);
        // Well-formed on the wire, but not text this route would have written.
        if (id === null) return fail(c, 400, "bad_request");
        after = id;
      }
      // One keyset page of the destination's drafts, in id order. A draft
      // created between two pages is read once where its id sorts, or is not
      // part of this walk at all; none is repeated and none is skipped.
      const page = await scope.repo.places.drafts({ limit, after });
      const drafts: AdminPlaceData[] = [];
      for (const row of page.rows) {
        const place = presentPlace(row);
        if (place !== null) drafts.push(place);
      }
      // The cursor is the last row read, served or not: a row the contract
      // refused must neither stall the page after it nor bring these rows back.
      const last = page.rows.at(-1);
      return ok(c, drafts, {
        ...metaOf(scope),
        nextCursor:
          page.more && last !== undefined ? cursorOf(c, last.id) : null,
      });
    },
  );

  r.post(
    "/destinations/:slug/places",
    route,
    requireRole("editor"),
    jsonWrite,
    async (c) => {
      const params = OPERATIONS.createAdminPlace.params.safeParse(
        c.req.param(),
      );
      if (!params.success) return fail(c, 400, "bad_request");
      const query = parseQuery(c, OPERATIONS.createAdminPlace.query);
      if (query === null || !query.ok) return fail(c, 400, "bad_request");
      const scope = await scopeFor(c, params.data.slug);
      const body = await readJsonBody(c);
      if (!body.ok) return fail(c, 400, "bad_request");
      // The default-locale rule is the destination's own.
      const parsed = adminPlaceCreateBody(
        scope.destination.defaultLocale,
      ).safeParse(body.value);
      if (!parsed.success) return fail(c, 400, "bad_request");
      const result = await scope.repo.places.create(
        toInput(parsed.data),
        actorOf(c),
      );
      return answerPlace(c, result, { ...metaOf(scope), status: 201 });
    },
  );

  r.get(
    "/destinations/:slug/places/:placeId",
    route,
    requireRole("editor"),
    async (c) => {
      const params = OPERATIONS.getAdminPlace.params.safeParse(c.req.param());
      if (!params.success) return fail(c, 400, "bad_request");
      const query = parseQuery(c, OPERATIONS.getAdminPlace.query);
      if (query === null || !query.ok) return fail(c, 400, "bad_request");
      const scope = await scopeFor(c, params.data.slug);
      const row = await scope.repo.places.byId(
        params.data.placeId.toLowerCase(),
      );
      // A place of another destination is the same 404 as a missing one.
      if (row === null) return fail(c, 404, "not_found");
      const place = presentPlace(row);
      if (place === null) return fail(c, 404, "not_found");
      return ok(c, place, metaOf(scope));
    },
  );

  r.patch(
    "/destinations/:slug/places/:placeId",
    route,
    requireRole("editor"),
    jsonWrite,
    async (c) => {
      const params = OPERATIONS.updateAdminPlace.params.safeParse(
        c.req.param(),
      );
      if (!params.success) return fail(c, 400, "bad_request");
      const query = parseQuery(c, OPERATIONS.updateAdminPlace.query);
      if (query === null || !query.ok) return fail(c, 400, "bad_request");
      const scope = await scopeFor(c, params.data.slug);
      const body = await readJsonBody(c);
      if (!body.ok) return fail(c, 400, "bad_request");
      const parsed = adminPlaceUpdateBody(
        scope.destination.defaultLocale,
      ).safeParse(body.value);
      if (!parsed.success) return fail(c, 400, "bad_request");
      // A stored row the response cannot present is the same 404 as on GET,
      // and before anything is written (round 2): the patch would commit and
      // its answer could not be served.
      const placeId = params.data.placeId.toLowerCase();
      const stored = await scope.repo.places.byId(placeId);
      if (stored === null || presentPlace(stored) === null) {
        return fail(c, 404, "not_found");
      }
      // The version the request holds is the row it reasons about: a stale one
      // is 409 before the row-dependent reviewed-locale check (07-6b round 3).
      // The repository keeps its own version guard for concurrent writes.
      if (stored.version !== parsed.data.version) {
        return fail(c, 409, "conflict");
      }
      // A reviewed locale is one the editor can see: it is stored or sent.
      // Anything else would be a silent no-op (07-6b round 2).
      const { reviewed, reviewed_fields: reviewedFields } = parsed.data;
      const reviewedLocales = [
        ...(reviewed ?? []),
        ...UI_LOCALES.filter(
          (locale) => reviewedFields?.[locale] !== undefined,
        ),
      ];
      if (
        reviewedLocales.some(
          (locale) =>
            stored.content[locale] === undefined &&
            parsed.data.content?.[locale] === undefined,
        )
      ) {
        return fail(c, 400, "bad_request");
      }
      const result = await scope.repo.places.update(
        placeId,
        parsed.data.version,
        toPatch(parsed.data),
        actorOf(c),
        reviewed,
        reviewedFields,
      );
      return answerPlace(c, result, metaOf(scope));
    },
  );
  return r;
}
