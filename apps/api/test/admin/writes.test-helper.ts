// TEST-ONLY: request helpers for the 07-6b write routes (publish, unpublish,
// media registration), shared by their tests and the tenant A/B cases.
import { headersOf, PLACES } from "./places.test-helper";
import type { World } from "../seed.test-helper";

/** A complete media registration body for Cotijuba. */
export const mediaBody = (over: Record<string, unknown> = {}) => ({
  storage_key: "media/praia.jpg",
  attribution: "A photographer",
  rights_note: "CC-BY-4.0, credited on the photo page",
  alt: { en: { text: "the beach at sunset", machineTranslated: false } },
  source: "synthetic",
  source_url: "https://example.invalid/media",
  checked_at: "2026-11-01T00:00:00.000Z",
  license: "CC-BY-4.0",
  ...over,
});

interface Send {
  headers?: Record<string, string>;
}

/** One POST write: JSON unless the test says otherwise, with the extras. */
async function post(
  w: World,
  path: string,
  email: string | undefined,
  data: unknown,
  extra: Send,
): Promise<Response> {
  return w.get(path, {
    method: "POST",
    body: data === undefined ? undefined : JSON.stringify(data),
    headers: {
      ...(await headersOf(w, email, {
        headers: { "content-type": "application/json" },
      })),
      ...extra.headers,
    },
  });
}

const base = (w: World, slug: string) => `${PLACES}/${slug}/places`;

export async function adminPublish(
  w: World,
  slug: string,
  placeId: string,
  email?: string,
  data: unknown = { version: 1 },
  extra: Send = {},
): Promise<Response> {
  return post(w, `${base(w, slug)}/${placeId}/publish`, email, data, extra);
}

export async function adminUnpublish(
  w: World,
  slug: string,
  placeId: string,
  email?: string,
  data: unknown = { version: 1 },
  extra: Send = {},
): Promise<Response> {
  return post(w, `${base(w, slug)}/${placeId}/unpublish`, email, data, extra);
}

export async function adminMedia(
  w: World,
  slug: string,
  placeId: string,
  email?: string,
  data: unknown = mediaBody(),
  extra: Send = {},
): Promise<Response> {
  return post(w, `${base(w, slug)}/${placeId}/media`, email, data, extra);
}

/** A place row's state as stored. */
export async function placeState(
  w: World,
  id: string,
): Promise<{ status: string; version: number } | null> {
  return (await w.stand
    .prepare("SELECT status, version FROM places WHERE id = ?")
    .bind(id)
    .first()) as { status: string; version: number } | null;
}

/** How many media rows and audit rows a destination holds. */
export async function writeCounts(
  w: World,
): Promise<{ mediaA: number; mediaB: number; auditA: number; auditB: number }> {
  const n = async (sql: string): Promise<number> =>
    ((await w.stand.prepare(sql).all()).results as { n: number }[])[0]?.n ?? 0;
  return {
    mediaA: await n(
      "SELECT COUNT(*) AS n FROM media WHERE destination_id = 'd-a'",
    ),
    mediaB: await n(
      "SELECT COUNT(*) AS n FROM media WHERE destination_id = 'd-b'",
    ),
    auditA: await n(
      "SELECT COUNT(*) AS n FROM content_audit WHERE destination_id = 'd-a'",
    ),
    auditB: await n(
      "SELECT COUNT(*) AS n FROM content_audit WHERE destination_id = 'd-b'",
    ),
  };
}
