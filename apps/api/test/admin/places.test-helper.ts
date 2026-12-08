// TEST-ONLY: fixtures and request helpers for the /v1/admin place routes
// (07-6a). The admin routes name a place by its UUID; the seeded world's
// place ids are slugs, so these add one draft per destination with a UUID.
import { seedRows } from "@guia-la/db/test-support";
import { expect } from "vitest";

import { TOKEN } from "../auth/route.test-helper";
import type { World } from "../seed.test-helper";

/** Fixed, well-formed UUIDs (version 4, variant 8). */
export const UUID = {
  a: {
    draft: "1f0e6d4c-2b3a-4c5d-8e9f-0a1b2c3d4e01",
    // Passes the database checks and fails the response contract.
    partial: "1f0e6d4c-2b3a-4c5d-8e9f-0a1b2c3d4e02",
  },
  b: { draft: "2a1b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4e02" },
  /** Well-formed, and no row has it. */
  missing: "7d2c4e8a-9b51-4f3a-8c7d-0e1f2a3b4c5e",
} as const;

const CHECKED = new Date("2026-11-01T00:00:00.000Z");

/** One complete locale entry whose name and summary both carry `name`. */
export const entry = (name: string) => ({
  name,
  summary: name + " summary",
  machineTranslated: false,
});
const prov = (t: "A" | "B") => ({
  source: "seed-" + t,
  sourceUrl: "https://example.invalid/" + t,
  checkedAt: CHECKED,
  license: "CC-BY-4.0",
  status: "draft" as const,
});

/**
 * Two more drafts, one per destination, named by UUID, plus one Cotijuba
 * draft with a partial entry. Each destination's draft is tagged SEED-A or
 * SEED-B so a leak is visible in any body.
 */
export async function seedAdminPlaces(w: World): Promise<void> {
  await seedRows(w.stand, w.a, "places", [
    {
      id: UUID.a.draft,
      slug: "editor-rascunho",
      categoryId: "beach",
      lat: -1.2,
      lng: -48.6,
      content: {
        en: entry("SEED-A EDITOR DRAFT"),
        "pt-BR": entry("SEED-A EDITOR DRAFT pt"),
      },
      ...prov("A"),
    },
    {
      id: UUID.a.partial,
      slug: "editor-parcial",
      categoryId: "beach",
      lat: 0,
      lng: 0,
      content: {
        en: { name: "SEED-A PARTIAL", machineTranslated: true } as never,
      },
      ...prov("A"),
    },
  ]);
  await seedRows(w.stand, w.b, "places", [
    {
      id: UUID.b.draft,
      slug: "editor-rascunho",
      categoryId: "beach",
      lat: -22,
      lng: -43,
      content: {
        "pt-BR": entry("SEED-B EDITOR DRAFT"),
        en: entry("SEED-B EDITOR DRAFT en"),
      },
      ...prov("B"),
    },
  ]);
}

/**
 * `count` more servable drafts of Cotijuba, each with a fresh UUID, on top of
 * the one the world seeds (whose id is not a UUID, so the routes drop it).
 * Answers their ids.
 */
export async function seedDrafts(w: World, count: number): Promise<string[]> {
  const ids = Array.from({ length: count }, () => crypto.randomUUID());
  await seedRows(
    w.stand,
    w.a,
    "places",
    ids.map((id, index) => ({
      id,
      slug: `bulk-draft-${index}`,
      categoryId: "beach",
      lat: 0,
      lng: 0,
      content: { en: entry(`SEED-A BULK ${index}`) },
      ...prov("A"),
    })),
  );
  return ids;
}

/** A well-formed UUID that sorts by its number: id 1 before id 2, as SQLite compares text. */
export const sortedUuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/**
 * A servable draft with the id given (see sortedUuid). `over` can make it one
 * the response contract refuses, as a row written outside the API can be.
 */
export const draftWith = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  slug: `draft-${id.slice(-2)}`,
  categoryId: "beach",
  lat: 0,
  lng: 0,
  content: { en: entry(`SEED-A DRAFT ${id.slice(-2)}`) },
  ...prov("A"),
  ...over,
});

/** A valid create body for Cotijuba (default locale en). */
export const placeBody = (over: Record<string, unknown> = {}) => ({
  slug: "praia-nova",
  category_id: "beach",
  lat: -1.5,
  lng: -48.5,
  source: "synthetic",
  source_url: "https://example.invalid/nova",
  checked_at: "2026-11-01T00:00:00.000Z",
  license: "CC-BY-4.0",
  content: { en: entry("NEW-PLACE-NAME") },
  ...over,
});

export const PLACES = "/v1/admin/destinations";
const JSON_TYPE = "application/json";

interface Send {
  headers?: Record<string, string>;
}
/** Headers of a request: its Access token when it has one, then the extras. */
export async function headersOf(
  w: World,
  email: string | undefined,
  extra: Send,
) {
  return {
    ...(email === undefined ? {} : { [TOKEN]: await w.token(email) }),
    ...extra.headers,
  };
}

/** GET .../places: the drafts of the destination. */
export async function adminList(
  w: World,
  slug: string,
  email?: string,
  extra: Send = {},
): Promise<Response> {
  return w.get(`${PLACES}/${slug}/places`, {
    headers: await headersOf(w, email, extra),
  });
}

/** GET .../places with a page query: the first page, or the one a cursor names. */
export async function adminPage(
  w: World,
  slug: string,
  email: string | undefined,
  query: Record<string, string>,
): Promise<Response> {
  const search = new URLSearchParams(query).toString();
  return w.get(`${PLACES}/${slug}/places?${search}`, {
    headers: await headersOf(w, email, {}),
  });
}

/** A page as the route answers it: the drafts, and the cursor of the page that follows. */
export interface Page {
  data: { id: string }[];
  next_cursor: string | null;
}
export const pageOf = async (res: Response) => (await res.json()) as Page;
/** A cursor as the wire carries it: base64url text of the id it was made from. */
export const cursorOf = (id: string) =>
  Buffer.from(id, "utf8").toString("base64url");

/** GET .../places/:placeId. */
export async function adminGet(
  w: World,
  slug: string,
  placeId: string,
  email?: string,
  extra: Send = {},
): Promise<Response> {
  return w.get(`${PLACES}/${slug}/places/${placeId}`, {
    headers: await headersOf(w, email, extra),
  });
}

/** POST .../places: `data` as JSON. A string is sent as it is. */
export async function adminPost(
  w: World,
  slug: string,
  email: string | undefined,
  data: unknown,
  extra: Send = {},
): Promise<Response> {
  return w.get(`${PLACES}/${slug}/places`, {
    method: "POST",
    body: typeof data === "string" ? data : JSON.stringify(data),
    headers: {
      ...(await headersOf(w, email, {
        headers: { "content-type": JSON_TYPE },
      })),
      ...extra.headers,
    },
  });
}

/** PATCH .../places/:placeId: `data` as JSON. A string is sent as it is. */
export async function adminPatch(
  w: World,
  slug: string,
  placeId: string,
  email: string | undefined,
  data: unknown,
  extra: Send = {},
): Promise<Response> {
  return w.get(`${PLACES}/${slug}/places/${placeId}`, {
    method: "PATCH",
    body: typeof data === "string" ? data : JSON.stringify(data),
    headers: {
      ...(await headersOf(w, email, {
        headers: { "content-type": JSON_TYPE },
      })),
      ...extra.headers,
    },
  });
}

/** Every audit row, oldest first. */
export async function auditRows(w: World): Promise<Record<string, unknown>[]> {
  return (
    await w.stand.prepare("SELECT * FROM content_audit ORDER BY id").all()
  ).results as Record<string, unknown>[];
}

/** A success envelope's data and meta. */
export const bodyOf = async (res: Response) =>
  (await res.json()) as {
    data: Record<string, unknown>;
    meta: Record<string, unknown>;
  };
/** The ids of a place list. */
export const idsOf = async (res: Response): Promise<string[]> =>
  ((await res.json()) as { data: { id: string }[] }).data.map(
    (place) => place.id,
  );
/** The code of an error envelope. */
export const errorCode = async (res: Response): Promise<string> =>
  ((await res.json()) as { error: { code: string } }).error.code;
/** A server-generated place id. */
export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** How many place rows and audit rows each destination holds. */
export interface Counts {
  placesA: number;
  placesB: number;
  auditA: number;
  auditB: number;
}

/** A denied write leaves all four as they were. */
export async function counts(w: World): Promise<Counts> {
  const n = async (sql: string): Promise<number> =>
    ((await w.stand.prepare(sql).all()).results as { n: number }[])[0]?.n ?? 0;
  return {
    placesA: await n(
      "SELECT COUNT(*) AS n FROM places WHERE destination_id = 'd-a'",
    ),
    placesB: await n(
      "SELECT COUNT(*) AS n FROM places WHERE destination_id = 'd-b'",
    ),
    auditA: await n(
      "SELECT COUNT(*) AS n FROM content_audit WHERE destination_id = 'd-a'",
    ),
    auditB: await n(
      "SELECT COUNT(*) AS n FROM content_audit WHERE destination_id = 'd-b'",
    ),
  };
}

/**
 * Every place, media and audit row of both destinations, contents included:
 * a denied write must leave each one exactly as it was, not just the counts.
 */
export async function contentState(
  w: World,
): Promise<Record<string, Record<string, unknown>[]>> {
  const rows = async (sql: string) =>
    (await w.stand.prepare(sql).all()).results as Record<string, unknown>[];
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const table of ["places", "media", "content_audit"]) {
    for (const t of ["a", "b"]) {
      out[`${table}.${t}`] = await rows(
        `SELECT * FROM ${table} WHERE destination_id = 'd-${t}' ORDER BY id`,
      );
    }
  }
  return out;
}

/**
 * Runs one denied request and proves it changed no place, media or audit row
 * in either destination. `send` runs after the snapshot, so neither the
 * request nor its token is minted before it.
 */
export async function deniedRequest(
  w: World,
  send: () => Promise<Response>,
  status: number,
  why: string,
): Promise<Response> {
  const before = await contentState(w);
  const res = await send();
  expect(res.status, why).toBe(status);
  expect(await contentState(w), why).toEqual(before);
  return res;
}
