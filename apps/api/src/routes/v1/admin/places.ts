// Editor place routes under /v1/admin (07-6a): the drafts of the path's
// destination, and the writes on a place. The token check is the one of the
// /v1/admin app these are mounted in; every route here also needs a role for
// that destination, and a write is JSON only and never cross-site.
import {
  OPERATIONS,
  adminPlaceCreateBody,
  adminPlaceDataSchema,
  adminPlaceUpdateBody,
} from "@guia-la/contracts";
import type {
  AdminPlaceCreateInput,
  AdminPlaceData,
  AdminPlaceUpdateInput,
} from "@guia-la/contracts";
import type {
  PlaceCreateInput,
  PlacePatch,
  PlaceWriteFailure,
  PlaceWriteResult,
  WriteActor,
} from "@guia-la/db";
import type { Context, MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { routePath } from "hono/route";

import type { ApiEnv } from "../../../app";
import { decodeBase64Url, encodeBase64Url } from "../../../auth/base64url";
import { isJsonContentType, readJsonBody } from "../../../body";
import { principalOf, scopeOf } from "../../../context";
import type { Scope } from "../../../context";
import { fail, ok } from "../../../envelope";
import type { MetaOptions } from "../../../envelope";
import { requireRole } from "../../../middleware/auth";
import { cache } from "../../../middleware/cache";
import { parseQuery } from "../../../query";

type PlaceRow = NonNullable<
  Awaited<ReturnType<Scope["repo"]["places"]["byId"]>>
>;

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
function cursorOf(c: Context<ApiEnv>, id: string): string {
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
function idOfCursor(cursor: string): string | null {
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

/**
 * A write is refused when the browser says the request is cross-site, and
 * takes JSON only: a form post, which no CORS preflight guards, can never
 * look like one. Both run after requireRole, so a caller without a token or
 * without a role learns nothing from them, and before the body is read.
 */
const jsonWrite: MiddlewareHandler<ApiEnv> = async (c, next) => {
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
 * The destination of the path. requireRole already found the caller a role
 * in it, so a destination that cannot be read here is a fault, not a miss.
 */
async function scopeFor(c: Context<ApiEnv>, slug: string): Promise<Scope> {
  const scope = await scopeOf(c, slug);
  if (scope === null) {
    throw new Error("the destination of a granted role is missing");
  }
  return scope;
}

/** The write's actor: the role requireRole found, the route pattern and the injected instant. Never the email. */
function actorOf(c: Context<ApiEnv>): WriteActor {
  return {
    role: principalOf(c).role,
    route: `${c.req.method} ${routePath(c)}`,
    at: c.get("now")(),
  };
}

/**
 * Where an answer comes from: the destination in the path. meta.locale is its
 * default; the content map is returned as stored, so no fallback applies.
 */
const metaOf = (scope: Scope) => ({
  destination: scope.destination.slug,
  locale: scope.destination.defaultLocale,
  source: "d1",
});

/**
 * A stored row as the wire contract has it: null, and logged without values,
 * when the row cannot be served. Only a row written outside the API can be
 * one (the writes validate everything the contract asks). Such a row is left
 * out of a list and is a 404 on its own route, and a PATCH of it is the same
 * 404, answered before anything is written (round 2).
 */
function present(row: PlaceRow): AdminPlaceData | null {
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

/** What a write the repository refused answers. */
function refused(c: Context<ApiEnv>, reason: PlaceWriteFailure): Response {
  switch (reason) {
    case "not_found":
      return fail(c, 404, "not_found");
    case "stale":
    case "slug_taken":
      return fail(c, 409, "conflict");
    case "unknown_category":
      return fail(c, 422, "unprocessable");
  }
}

/**
 * What the repository's answer becomes: the refusal with its status, or the
 * row it wrote. A committed write whose row cannot be presented is a fault
 * (500): the API's own writes always present, and a row that was unservable
 * before the patch is already a 404, so this cannot honestly happen.
 */
function answer(
  c: Context<ApiEnv>,
  result: PlaceWriteResult,
  meta: MetaOptions,
): Response {
  if (!result.ok) return refused(c, result.reason);
  const place = present(result.row);
  if (place === null) {
    throw new Error("a committed write cannot be presented");
  }
  return ok(c, place, meta);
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
        const place = present(row);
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
      return answer(c, result, { ...metaOf(scope), status: 201 });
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
      const place = present(row);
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
      if (stored === null || present(stored) === null) {
        return fail(c, 404, "not_found");
      }
      const result = await scope.repo.places.update(
        placeId,
        parsed.data.version,
        toPatch(parsed.data),
        actorOf(c),
      );
      return answer(c, result, metaOf(scope));
    },
  );
  return r;
}
