// Media registration under /v1/admin (07-6b): metadata for a photo of a place,
// registered as a draft. No upload, presign or R2 exists until 07-7, so
// storage_key is metadata only and nothing here talks to a bucket.
import { OPERATIONS, adminMediaDataSchema } from "@guia-la/contracts";
import { Hono } from "hono";
import type { Context } from "hono";

import type { ApiEnv } from "../../../app";
import { readJsonBody } from "../../../body";
import { ok, fail } from "../../../envelope";
import { requireRole } from "../../../middleware/auth";
import { cache } from "../../../middleware/cache";
import { parseQuery } from "../../../query";
import { actorOf, jsonWrite, metaOf, scopeFor } from "./shared";

async function handle(c: Context<ApiEnv>): Promise<Response> {
  const params = OPERATIONS.createAdminMedia.params.safeParse(c.req.param());
  if (!params.success) return fail(c, 400, "bad_request");
  const query = parseQuery(c, OPERATIONS.createAdminMedia.query);
  if (query === null || !query.ok) return fail(c, 400, "bad_request");
  const scope = await scopeFor(c, params.data.slug);
  const body = await readJsonBody(c);
  if (!body.ok) return fail(c, 400, "bad_request");
  const parsed = OPERATIONS.createAdminMedia.body.safeParse(body.value);
  if (!parsed.success) return fail(c, 400, "bad_request");
  const { attribution, license } = parsed.data;
  // Well formed, but the metadata is missing (absent or blank): 422, never a
  // 400 shape error.
  if (
    license === undefined ||
    attribution === undefined ||
    license.trim() === "" ||
    attribution.trim() === ""
  ) {
    return fail(c, 422, "unprocessable");
  }
  const placeId = params.data.placeId.toLowerCase();
  // The route check: a place of another destination is the same 404 as a miss.
  // The (destination_id, place_id) composite key is the backstop behind it.
  const stored = await scope.repo.places.byId(placeId);
  if (stored === null) return fail(c, 404, "not_found");
  const result = await scope.repo.media.create(
    {
      placeId,
      storageKey: parsed.data.storage_key,
      attribution,
      rightsNote: parsed.data.rights_note,
      alt: parsed.data.alt,
      source: parsed.data.source,
      sourceUrl: parsed.data.source_url,
      checkedAt: new Date(parsed.data.checked_at),
      license,
    },
    actorOf(c),
  );
  if (!result.ok) return fail(c, 404, "not_found");
  const row = result.row;
  const data = adminMediaDataSchema.safeParse({
    id: row.id,
    place_id: row.placeId,
    storage_key: row.storageKey,
    attribution: row.attribution,
    rights_note: row.rightsNote,
    alt: row.alt,
    source: row.source,
    source_url: row.sourceUrl,
    checked_at: row.checkedAt.toISOString(),
    license: row.license,
    status: row.status,
  });
  if (!data.success) {
    throw new Error("a committed media write cannot be presented");
  }
  return ok(c, data.data, { ...metaOf(scope), status: 201 });
}

export function adminMediaRoutes() {
  const r = new Hono<ApiEnv>();
  const route = cache("private-no-store");

  r.post(
    "/destinations/:slug/places/:placeId/media",
    route,
    requireRole("editor"),
    jsonWrite,
    (c) => handle(c),
  );
  return r;
}
