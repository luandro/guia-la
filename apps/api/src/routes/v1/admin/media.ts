// Media registration under /v1/admin (07-6b): metadata for a photo of a place,
// registered as a draft. No upload, presign or R2 exists until 07-7, so
// storage_key is metadata only and nothing here talks to a bucket.
import { isBlank } from "@guia-la/core";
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
  const params = OPERATIONS.registerAdminMedia.params.safeParse(c.req.param());
  if (!params.success) return fail(c, 400, "bad_request");
  const query = parseQuery(c, OPERATIONS.registerAdminMedia.query);
  if (query === null || !query.ok) return fail(c, 400, "bad_request");
  const scope = await scopeFor(c, params.data.slug);
  const body = await readJsonBody(c);
  if (!body.ok) return fail(c, 400, "bad_request");
  const parsed = OPERATIONS.registerAdminMedia.body.safeParse(body.value);
  if (!parsed.success) return fail(c, 400, "bad_request");
  const { attribution, license } = parsed.data;
  // Well formed, but the rights metadata is missing (absent or only
  // whitespace, Unicode included): 422, never a 400 shape error.
  if (
    license === undefined ||
    attribution === undefined ||
    [license, attribution, parsed.data.rights_note, parsed.data.source].some(
      isBlank,
    )
  ) {
    return fail(c, 422, "unprocessable");
  }
  // The route knows the destination's default locale, so it is the one that
  // can require its alt text: present, non-blank, and not a translation.
  const base = parsed.data.alt[scope.destination.defaultLocale];
  if (
    base === undefined ||
    isBlank(base.text) ||
    base.machineTranslated !== false
  ) {
    return fail(c, 422, "unprocessable");
  }
  // Every other locale follows the same blank rule (07-6b round 3): a
  // structurally valid entry with empty text would reach the repository,
  // whose strict shape refuses it with a RangeError (a 500). 422 first,
  // before any query.
  if (Object.values(parsed.data.alt).some((item) => isBlank(item.text))) {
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
  // The insert selects from the place, so a missing one writes no row; a
  // source_url the column CHECK refused is a bad request, not a server fault.
  if (!result.ok) {
    return result.reason === "invalid_source_url"
      ? fail(c, 400, "bad_request")
      : fail(c, 404, "not_found");
  }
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
