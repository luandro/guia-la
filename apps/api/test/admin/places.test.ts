// The /v1/admin place routes (07-6a): the drafts of the path's destination,
// and writes that carry an optimistic version and one audit row.
import { createRepositoryContext } from "@guia-la/db";
import { seedRows } from "@guia-la/db/test-support";
import { OPERATIONS } from "@guia-la/contracts";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "../../src/app";
import { EDITORS, FIXED_NOW, IDS, world } from "../seed.test-helper";
import { TOKEN } from "../auth/route.test-helper";
import {
  adminGet,
  adminList,
  adminPage,
  adminPatch,
  adminPost,
  auditRows,
  bodyOf as body,
  counts,
  cursorOf,
  draftWith,
  entry,
  errorCode as code,
  idsOf,
  pageOf,
  placeBody,
  seedAdminPlaces,
  seedDrafts,
  sortedUuid,
  UUID,
  UUID_RE,
} from "./places.test-helper";
import type { Page } from "./places.test-helper";

/** A draft of destination A with the given id and slug. */
const draftRow = (id: string, slug: string) => ({
  id,
  slug,
  categoryId: "beach",
  lat: 0,
  lng: 0,
  content: { en: entry("SEED-A EXTRA DRAFT") },
  source: "seed-A",
  sourceUrl: "https://example.invalid/a",
  checkedAt: FIXED_NOW,
  license: "CC-BY-4.0",
  status: "draft" as const,
});

describe("POST /v1/admin/destinations/:slug/places", () => {
  it("creates a draft at version 1 and answers 201 with the admin place, private and never cached", async () => {
    const w = await world();
    const res = await adminPost(w, "cotijuba", EDITORS.a, placeBody());
    const text = await res.text();
    expect(res.status, text).toBe(201);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("vary")).toBeNull();
    expect(res.headers.get("set-cookie")).toBeNull();
    const parsed = JSON.parse(text);
    expect(
      OPERATIONS.createAdminPlace.response.safeParse(parsed).success,
      text,
    ).toBe(true);
    expect(parsed.data).toMatchObject({
      slug: "praia-nova",
      category_id: "beach",
      lat: -1.5,
      lng: -48.5,
      source: "synthetic",
      source_url: "https://example.invalid/nova",
      checked_at: "2026-11-01T00:00:00.000Z",
      license: "CC-BY-4.0",
      content: {
        en: {
          name: "NEW-PLACE-NAME",
          summary: "NEW-PLACE-NAME summary",
          machineTranslated: false,
        },
      },
      status: "draft",
      version: 1,
    });
    expect(parsed.data.id).toMatch(UUID_RE);
    expect(Object.keys(parsed.data).sort()).toEqual(
      Object.keys(placeBody()).concat("id", "status", "version").sort(),
    );
    expect(parsed.meta).toMatchObject({
      destination: "cotijuba",
      locale: "en",
      fallback: false,
      source: "d1",
      valid_until: null,
      cache: "private-no-store",
      generated_at: FIXED_NOW.toISOString(),
    });
  });

  it("writes exactly one audit row: the role, the route pattern and the instant, never the editor", async () => {
    const w = await world();
    const created = await adminPost(w, "cotijuba", EDITORS.a, placeBody());
    const { data } = await body(created);
    const rows = await auditRows(w);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      destination_id: "d-a",
      editor: "redacted",
      actor_role: "editor",
      entity_type: "place",
      entity_id: data.id,
      action: "create",
      route: "POST /v1/admin/destinations/:slug/places",
      occurred_at: FIXED_NOW.getTime(),
      before_summary: null,
      after_summary: '{"version":1}',
      // Nothing of the place is copied: the marker in both text columns.
      source: "redacted",
      source_url: "https://redacted.invalid",
    });
    // No address, no content text, anywhere in the row.
    const logged = JSON.stringify(rows);
    for (const part of [EDITORS.a, "@", "NEW-PLACE-NAME"]) {
      expect(logged, part).not.toContain(part);
    }
  });

  it("an admin of the destination creates too, and is audited as admin", async () => {
    const w = await world();
    expect(
      (await adminPost(w, "cotijuba", EDITORS.adminA, placeBody())).status,
    ).toBe(201);
    expect(await auditRows(w)).toMatchObject([
      { actor_role: "admin", editor: "redacted", action: "create" },
    ]);
  });

  it("takes the instant of the audit row from the injected clock", async () => {
    const later = new Date(FIXED_NOW.getTime() + 5 * 60_000);
    const w = await world({ now: () => later });
    expect(
      (await adminPost(w, "cotijuba", EDITORS.a, placeBody())).status,
    ).toBe(201);
    expect(await auditRows(w)).toMatchObject([
      { occurred_at: later.getTime() },
    ]);
  });

  it("a body that carries destination_id, id, status, version or created_by is 400 and writes nothing", async () => {
    const w = await world();
    const before = await counts(w);
    for (const key of [
      "destination_id",
      "id",
      "status",
      "version",
      "created_by",
      "actor_role",
    ]) {
      const res = await adminPost(w, "cotijuba", EDITORS.a, {
        ...placeBody(),
        [key]: "d-b",
      });
      expect(res.status, key).toBe(400);
      expect(await code(res), key).toBe("bad_request");
    }
    expect(await counts(w)).toEqual(before);
  });

  it("an unknown key, a bad value, an unknown locale or an empty content is 400 and writes nothing", async () => {
    const w = await world();
    const before = await counts(w);
    const translated = { ...entry("N"), machineTranslated: true };
    const bad: [string, Record<string, unknown>][] = [
      ["an unknown key", { notes: "x" }],
      ["latitude 91", { lat: 91 }],
      ["an empty slug", { slug: "" }],
      ["a slug of 101 characters", { slug: "a".repeat(101) }],
      ["an http source", { source_url: "http://example.invalid/x" }],
      ["a source without a host", { source_url: "https://" }],
      ["an unknown locale", { content: { xx: entry("X") } }],
      ["a partial entry", { content: { en: { name: "N" } } }],
      ["no locale", { content: {} }],
      ["a checked_at before the epoch", { checked_at: "1969-12-31T00:00:00Z" }],
      [
        "the default locale machine translated",
        { content: { en: translated } },
      ],
    ];
    for (const [name, change] of bad) {
      const res = await adminPost(w, "cotijuba", EDITORS.a, placeBody(change));
      expect(res.status, name).toBe(400);
      expect(await code(res), name).toBe("bad_request");
    }
    expect(await auditRows(w)).toHaveLength(0);
    expect(await counts(w)).toEqual(before);
  });

  it("a source_url the contract takes but the column CHECK refuses is 400, never 500", async () => {
    const w = await world();
    const before = await counts(w);
    const res = await adminPost(
      w,
      "cotijuba",
      EDITORS.a,
      placeBody({ source_url: "https://-x.invalid" }),
    );
    expect(res.status).toBe(400);
    expect(await code(res)).toBe("bad_request");
    expect(await auditRows(w)).toHaveLength(0);
    expect(await counts(w)).toEqual(before);
  });

  it("the default-locale rule follows the destination: Serra's is pt-BR", async () => {
    const w = await world();
    const translated = { ...entry("N"), machineTranslated: true };
    const refused = await adminPost(
      w,
      "serra",
      EDITORS.b,
      placeBody({ content: { "pt-BR": translated } }),
    );
    expect(refused.status).toBe(400);
    // The English entry may be machine translated there.
    const taken = await adminPost(
      w,
      "serra",
      EDITORS.b,
      placeBody({ content: { en: translated } }),
    );
    expect(taken.status).toBe(201);
  });

  it("a slug taken in the destination is 409 conflict and an unknown category is 422 unprocessable; nothing is written", async () => {
    const w = await world();
    const before = await counts(w);
    const taken = await adminPost(
      w,
      "cotijuba",
      EDITORS.a,
      placeBody({ slug: "praia" }),
    );
    expect(taken.status).toBe(409);
    expect(await code(taken)).toBe("conflict");
    const category = await adminPost(
      w,
      "cotijuba",
      EDITORS.a,
      placeBody({ slug: "livre", category_id: "nope" }),
    );
    expect(category.status).toBe(422);
    expect(await code(category)).toBe("unprocessable");
    expect(await auditRows(w)).toHaveLength(0);
    expect(await counts(w)).toEqual(before);
    // The same slug is free in the other destination.
    expect((await adminPost(w, "serra", EDITORS.b, placeBody())).status).toBe(
      201,
    );
  });

  it("a new draft stays off the public routes and shows in its own editor's list", async () => {
    const w = await world();
    const created = await adminPost(w, "cotijuba", EDITORS.a, placeBody());
    expect(created.status).toBe(201);
    const { data } = await body(created);
    const list = await (
      await w.get("/v1/destinations/cotijuba/places?limit=100")
    ).text();
    expect(list).not.toContain(data.id);
    expect(list).not.toContain("praia-nova");
    expect(list).not.toContain("NEW-PLACE-NAME");
    expect(
      (await w.get("/v1/destinations/cotijuba/places/praia-nova")).status,
    ).toBe(404);
    expect(await idsOf(await adminList(w, "cotijuba", EDITORS.a))).toContain(
      data.id,
    );
  });
});

describe("GET /v1/admin/destinations/:slug/places", () => {
  it("lists the drafts of that destination only, for the roles of that destination", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const res = await adminList(w, "cotijuba", EDITORS.a);
    expect(res.status).toBe(200);
    const parsed = (await res.json()) as { data: { id: string }[] };
    expect(OPERATIONS.listAdminPlaces.response.safeParse(parsed).success).toBe(
      true,
    );
    const listed: string[] = parsed.data.map((place) => place.id);
    expect(listed).toContain(UUID.a.draft);
    // Not the other destination's draft, and no published place.
    for (const other of [UUID.b.draft, IDS.a.place, IDS.a.fonte, IDS.a.cafe]) {
      expect(listed, other).not.toContain(other);
    }
    // Serra's editor sees Serra's draft and nothing of Cotijuba.
    const serra = await (await adminList(w, "serra", EDITORS.b)).text();
    expect(serra).toContain(UUID.b.draft);
    expect(serra).toContain("SEED-B");
    expect(serra).not.toMatch(/SEED-A|cotijuba/);
    // An admin of the destination reads the same list as its editor.
    expect(
      await idsOf(await adminList(w, "cotijuba", EDITORS.adminA)),
    ).toContain(UUID.a.draft);
  });

  it("sends the exact private header and meta, and refuses every key but the page's", async () => {
    const w = await world();
    const res = await adminList(w, "serra", EDITORS.b);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("vary")).toBeNull();
    expect(res.headers.get("set-cookie")).toBeNull();
    // meta.locale is the destination's default, not a hardcoded one.
    expect((await body(res)).meta).toMatchObject({
      destination: "serra",
      locale: "pt-BR",
      fallback: false,
      source: "d1",
      cache: "private-no-store",
    });
    for (const path of [
      "?status=published",
      "?destination=serra",
      "?locale=en",
      "?offset=5",
    ]) {
      const refused = await w.get(
        `/v1/admin/destinations/cotijuba/places${path}`,
        {
          headers: { [TOKEN]: await w.token(EDITORS.a) },
        },
      );
      expect(refused.status, path).toBe(400);
      expect(await code(refused), path).toBe("bad_request");
    }
    // The page's own two keys are taken.
    const paged = await adminPage(w, "serra", EDITORS.b, { limit: "5" });
    expect(paged.status).toBe(200);
    expect(paged.headers.get("cache-control")).toBe("private, no-store");
  });

  it("leaves out a draft the response contract cannot serve and answers the rest", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const res = await adminList(w, "cotijuba", EDITORS.a);
    expect(res.status).toBe(200);
    const listed = await idsOf(res);
    expect(listed).not.toContain(UUID.a.partial);
    expect(listed).toContain(UUID.a.draft);
  });

  it("the drafts are on no public route", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    for (const [dest, slug] of [
      ["cotijuba", "editor-rascunho"],
      ["serra", "editor-rascunho"],
      ["cotijuba", "editor-parcial"],
      ["cotijuba", "rascunho"],
      ["serra", "rascunho"],
    ]) {
      expect(
        (await w.get(`/v1/destinations/${dest}/places/${slug}`)).status,
        slug,
      ).toBe(404);
    }
    for (const dest of ["cotijuba", "serra"]) {
      const text = await (
        await w.get(`/v1/destinations/${dest}/places?limit=100`)
      ).text();
      expect(text, dest).not.toMatch(/EDITOR DRAFT|PARTIAL|DRAFT/);
    }
  });

  it("pages the drafts by cursor: each exactly once, past a thousand, with a draft created between pages", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const w = await world();
      const bulk = await seedDrafts(w, 1003);
      const seen: string[] = [];
      const sizes: number[] = [];
      let cursor: string | null = null;
      let created: string | undefined;
      for (let page = 1; ; page++) {
        // A walk that never ends would hang: eleven pages is what is expected.
        expect(page, "pages walked").toBeLessThan(15);
        const res = await adminPage(
          w,
          "cotijuba",
          EDITORS.a,
          cursor === null ? { limit: "100" } : { limit: "100", cursor },
        );
        const text = await res.text();
        expect(res.status, text).toBe(200);
        expect(
          OPERATIONS.listAdminPlaces.response.safeParse(JSON.parse(text))
            .success,
          text,
        ).toBe(true);
        const parsed = JSON.parse(text) as Page;
        sizes.push(parsed.data.length);
        seen.push(...parsed.data.map((place) => place.id));
        cursor = parsed.next_cursor;
        if (page === 1) {
          // A draft lands between the first page and the second.
          const posted = await adminPost(
            w,
            "cotijuba",
            EDITORS.a,
            placeBody({ slug: "between-pages" }),
          );
          expect(posted.status).toBe(201);
          created = String((await body(posted)).data.id);
        }
        if (cursor === null) break;
      }
      // Ten pages of a hundred, then the rows left over.
      expect(sizes).toHaveLength(11);
      expect(sizes.slice(0, 10)).toEqual(Array.from({ length: 10 }, () => 100));
      // Each draft exactly once: the new one included when it sorts after
      // the cursor, and the seeded draft whose id is not a UUID on no page.
      expect(new Set(seen).size).toBe(seen.length);
      expect(bulk.filter((id) => seen.includes(id))).toHaveLength(1003);
      expect(seen.filter((id) => id === created).length).toBeLessThanOrEqual(1);
      expect(seen).not.toContain(IDS.a.draft);
    } finally {
      spy.mockRestore();
    }
  }, 20_000);

  it("the cursor is the last row read, so a draft the response cannot serve neither stalls a page nor repeats one", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const w = await world();
      // Written out of id order on purpose: the list is in id order.
      const partial = {
        content: { en: { name: "SEED-A PARTIAL", machineTranslated: true } },
      };
      await seedRows(w.stand, w.a, "places", [
        draftWith(sortedUuid(5)),
        draftWith(sortedUuid(1)),
        draftWith(sortedUuid(3), partial),
        draftWith(sortedUuid(6)),
        draftWith(sortedUuid(2)),
        draftWith(sortedUuid(4), partial),
      ]);
      const walk: string[][] = [];
      const cursors: string[] = [];
      let cursor: string | undefined;
      do {
        const res = await adminPage(
          w,
          "cotijuba",
          EDITORS.a,
          cursor === undefined ? { limit: "2" } : { limit: "2", cursor },
        );
        expect(res.status).toBe(200);
        const page = await pageOf(res);
        walk.push(page.data.map((place) => place.id.slice(-2)));
        cursor = page.next_cursor ?? undefined;
        if (cursor !== undefined) cursors.push(cursor);
      } while (cursor !== undefined);
      // Two rows are read a page: two served, the two partial ones (none
      // served), two served, then the seeded draft whose id is not a UUID.
      expect(walk).toEqual([["01", "02"], [], ["05", "06"], []]);
      // A page that served nothing still says where the next one starts.
      expect(cursors).toHaveLength(3);
      // Opaque: the base64url of the last row read, never the id itself.
      expect(cursors).toEqual([2, 4, 6].map((n) => cursorOf(sortedUuid(n))));
    } finally {
      spy.mockRestore();
    }
  });

  it("answers fifty rows by default, and one to a hundred as asked, in id order", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const w = await world();
      const bulk = await seedDrafts(w, 120);
      // The order SQLite compares text in is the order JS sorts these in.
      const order = [...bulk].sort();
      const first = await pageOf(await adminList(w, "cotijuba", EDITORS.a));
      expect(first.data.map((place) => place.id)).toEqual(order.slice(0, 50));
      expect(first.next_cursor).toBeTypeOf("string");
      const one = await pageOf(
        await adminPage(w, "cotijuba", EDITORS.a, { limit: "1" }),
      );
      expect(one.data.map((place) => place.id)).toEqual(order.slice(0, 1));
      const hundred = await pageOf(
        await adminPage(w, "cotijuba", EDITORS.a, { limit: "100" }),
      );
      expect(hundred.data.map((place) => place.id)).toEqual(
        order.slice(0, 100),
      );
      const rest = await pageOf(
        await adminPage(w, "cotijuba", EDITORS.a, {
          limit: "100",
          cursor: hundred.next_cursor!,
        }),
      );
      expect(rest.data.map((place) => place.id)).toEqual(order.slice(100));
      expect(rest.next_cursor).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it("a cursor that names no row answers an empty last page", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const res = await adminPage(w, "cotijuba", EDITORS.a, {
      cursor: cursorOf("zzzzzzzz-zzzz-4zzz-8zzz-zzzzzzzzzzzz"),
    });
    const text = await res.text();
    // The empty page is still the strict list response: data [], next_cursor null.
    expect(
      OPERATIONS.listAdminPlaces.response.safeParse(JSON.parse(text)).success,
      text,
    ).toBe(true);
    const beyond = JSON.parse(text) as Page;
    expect(beyond.data).toEqual([]);
    expect(beyond.next_cursor).toBeNull();
  });

  it("replays a cursor at an id of exactly the maximum length", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const w = await world();
      // 200 characters: the longest id a cursor carries, sorting before the
      // UUID that follows. The response contract cannot serve it (not a UUID).
      const longest =
        "00000000-0000-4000-8000-" + "0".repeat(12) + "a".repeat(164);
      expect(longest).toHaveLength(200);
      await seedRows(w.stand, w.a, "places", [
        draftRow(longest, "longest-id"),
        draftRow(sortedUuid(1), "after-longest-1"),
        draftRow(sortedUuid(2), "after-longest-2"),
      ]);
      const first = await pageOf(
        await adminPage(w, "cotijuba", EDITORS.a, { limit: "1" }),
      );
      expect(first.data).toEqual([]);
      expect(first.next_cursor).toBe(cursorOf(longest));
      const second = await pageOf(
        await adminPage(w, "cotijuba", EDITORS.a, {
          limit: "2",
          cursor: first.next_cursor!,
        }),
      );
      // No repeat of the boundary row, no skip of the rows after it.
      expect(second.data.map((place) => place.id)).toEqual([
        sortedUuid(1),
        sortedUuid(2),
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it("replays a cursor at an id that starts with U+FEFF", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const w = await world();
      // String.fromCodePoint, not a \u escape: the character is the point.
      // A decoder that strips a leading BOM would name "a" instead and the
      // walk would read the same row again forever.
      const bom = String.fromCodePoint(0xfeff) + "a";
      const afterBom = String.fromCodePoint(0xfeff) + "b";
      await seedRows(w.stand, w.a, "places", [
        draftRow("z", "anchor"),
        draftRow(bom, "bom"),
        draftRow(afterBom, "after-bom"),
      ]);
      const first = await pageOf(
        await adminPage(w, "cotijuba", EDITORS.a, {
          limit: "1",
          cursor: cursorOf("z"),
        }),
      );
      expect(first.data).toEqual([]);
      expect(first.next_cursor).toBe(cursorOf(bom));
      const second = await pageOf(
        await adminPage(w, "cotijuba", EDITORS.a, {
          limit: "1",
          cursor: first.next_cursor!,
        }),
      );
      // The next page moves past the U+FEFF row: no repeat, and the last page.
      expect(second.next_cursor).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it("a stored id no cursor can carry fails closed with a logged 500, never an unreplayable cursor", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const w = await world();
      // 201 characters sorts first, and a row follows it, so a cursor would be
      // emitted: the route must refuse the page instead of writing one no
      // later request can replay (the read bound would answer 400).
      await w.stand
        .prepare(
          "INSERT INTO places (id, destination_id, slug, category_id, lat, lng, content, source, source_url, checked_at, license, status) VALUES (?, 'd-a', 'too-long', 'beach', 0, 0, '{}', 'seed-A', 'https://example.invalid/a', ?, 'CC-BY-4.0', 'draft')",
        )
        .bind("a".repeat(201), FIXED_NOW.getTime())
        .run();
      const res = await adminPage(w, "cotijuba", EDITORS.a, { limit: "1" });
      const text = await res.text();
      expect(res.status, text).toBe(500);
      expect(JSON.parse(text).error.code).toBe("internal_error");
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("an empty stored id at a page boundary fails closed with a logged 500, never an unreplayable cursor", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const w = await world();
      // SQLite accepts an empty places.id. It sorts first and a row follows it,
      // so the page would end on it and write next_cursor "" - a cursor the
      // read bound rejects (it names at least one character).
      for (const [id, slug] of [
        ["", "empty-id"],
        [sortedUuid(1), "after-empty"],
      ] as const) {
        await w.stand
          .prepare(
            "INSERT INTO places (id, destination_id, slug, category_id, lat, lng, content, source, source_url, checked_at, license, status) VALUES (?, 'd-a', ?, 'beach', 0, 0, '{}', 'seed-A', 'https://example.invalid/a', ?, 'CC-BY-4.0', 'draft')",
          )
          .bind(id, slug, FIXED_NOW.getTime())
          .run();
      }
      const res = await adminPage(w, "cotijuba", EDITORS.a, { limit: "1" });
      const text = await res.text();
      expect(res.status, text).toBe(500);
      expect(JSON.parse(text).error.code).toBe("internal_error");
      expect(spy).toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("a malformed cursor, a limit out of range or a repeated key is 400, like any unknown key", async () => {
    const w = await world();
    for (const query of [
      "?cursor=",
      "?cursor=%2Fw",
      "?cursor=abc=",
      "?cursor=%2B%2B",
      // Well-formed text of an id longer than any stored one.
      "?cursor=" + cursorOf("x".repeat(201)),
      "?limit=0",
      "?limit=101",
      "?limit=abc",
      "?limit=",
      "?limit=5&limit=6",
      "?cursor=YWJj&cursor=ZGVm",
      "?status=published",
      "?destination=serra",
    ]) {
      const refused = await w.get(
        `/v1/admin/destinations/cotijuba/places${query}`,
        {
          headers: { [TOKEN]: await w.token(EDITORS.a) },
        },
      );
      expect(refused.status, query).toBe(400);
      expect(await code(refused), query).toBe("bad_request");
    }
  });
});

describe("GET /v1/admin/destinations/:slug/places/:placeId", () => {
  it("answers a draft of the destination by its UUID, whatever letter case", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const res = await adminGet(w, "cotijuba", UUID.a.draft, EDITORS.a);
    expect(res.status).toBe(200);
    const parsed = (await res.json()) as { data: Record<string, unknown> };
    expect(OPERATIONS.getAdminPlace.response.safeParse(parsed).success).toBe(
      true,
    );
    expect(parsed.data).toMatchObject({
      id: UUID.a.draft,
      slug: "editor-rascunho",
      status: "draft",
      version: 1,
      content: { en: { name: "SEED-A EDITOR DRAFT" } },
    });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    // A UUID is case-insensitive; the row answers with the id it stores.
    const upper = await adminGet(
      w,
      "cotijuba",
      UUID.a.draft.toUpperCase(),
      EDITORS.a,
    );
    expect(upper.status).toBe(200);
    expect((await body(upper)).data.id).toBe(UUID.a.draft);
  });

  it("is 404 for a missing id and for another destination's id, and 400 for an id that is not a UUID", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    for (const placeId of [UUID.missing, UUID.b.draft]) {
      const res = await adminGet(w, "cotijuba", placeId, EDITORS.a);
      expect(res.status, placeId).toBe(404);
      expect(await code(res)).toBe("not_found");
    }
    for (const placeId of [
      "pa-praia",
      "praia",
      "1f0e6d4c",
      "1f0e6d4c-2b3a-4c5d-0e9f-0a1b2c3d4e01",
    ]) {
      const res = await adminGet(w, "cotijuba", placeId, EDITORS.a);
      expect(res.status, placeId).toBe(400);
    }
  });

  it("an Access user without a role, or with one elsewhere, is 403 by slug and by id, and learns nothing", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    for (const [email, slug, placeId] of [
      [EDITORS.b, "cotijuba", UUID.a.draft],
      [EDITORS.b, "cotijuba", UUID.missing],
      [EDITORS.stranger, "cotijuba", UUID.a.draft],
      [EDITORS.a, "serra", UUID.b.draft],
      [EDITORS.adminA, "serra", UUID.b.draft],
      [EDITORS.a, "nowhere", UUID.a.draft],
    ] as const) {
      const res = await adminGet(w, slug, placeId, email);
      expect(res.status, `${email} on ${slug}`).toBe(403);
      const text = await res.text();
      expect(text).not.toMatch(/SEED-|draft|praia|editor-/);
      expect(res.headers.get("cache-control")).toBe("no-store");
    }
    // The path is checked once the token is verified.
    for (const [slug, placeId] of [
      ["Not_A_Slug", UUID.a.draft],
      ["cotijuba", "nope"],
    ] as const) {
      expect((await adminGet(w, slug, placeId, EDITORS.a)).status).toBe(400);
    }
  });
});

describe("PATCH /v1/admin/destinations/:slug/places/:placeId", () => {
  const DETAIL = `/v1/admin/destinations/cotijuba/places/${UUID.a.draft}`;

  it("updates at the version sent, answers 200 with the new row and audits the changed names only", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const res = await adminPatch(w, "cotijuba", UUID.a.draft, EDITORS.a, {
      version: 1,
      lat: 10.5,
      // One locale: every other one stays as it is.
      content: { "pt-BR": entry("PATCHED-NAME") },
    });
    const text = await res.text();
    expect(res.status, text).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const parsed = JSON.parse(text);
    expect(
      OPERATIONS.updateAdminPlace.response.safeParse(parsed).success,
      text,
    ).toBe(true);
    expect(parsed.data).toMatchObject({
      id: UUID.a.draft,
      version: 2,
      lat: 10.5,
      status: "draft",
      content: {
        en: { name: "SEED-A EDITOR DRAFT" },
        "pt-BR": { name: "PATCHED-NAME" },
      },
    });
    expect(parsed.meta).toMatchObject({
      destination: "cotijuba",
      cache: "private-no-store",
    });
    const rows = await auditRows(w);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      destination_id: "d-a",
      entity_id: UUID.a.draft,
      action: "update",
      editor: "redacted",
      actor_role: "editor",
      route: "PATCH /v1/admin/destinations/:slug/places/:placeId",
      occurred_at: FIXED_NOW.getTime(),
      before_summary: '{"version":1}',
      after_summary:
        '{"version":2,"changed":["lat","content"],"locales":["pt-BR"]}',
    });
    // Names and versions only: no value, no address.
    const logged = JSON.stringify(rows);
    for (const part of [EDITORS.a, "@", "PATCHED-NAME", "10.5"]) {
      expect(logged, part).not.toContain(part);
    }
    // What the editor wrote is what the next read returns.
    expect(
      await body(await adminGet(w, "cotijuba", UUID.a.draft, EDITORS.a)),
    ).toEqual(parsed);
  });

  it("a stale version is 409 conflict and nothing changes", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const before = await counts(w);
    const ahead = await adminPatch(w, "cotijuba", UUID.a.draft, EDITORS.a, {
      version: 2,
      lat: 1,
    });
    expect(ahead.status).toBe(409);
    expect(await code(ahead)).toBe("conflict");
    expect(await counts(w)).toEqual(before);
    expect(await auditRows(w)).toHaveLength(0);
    // After a real update the version the editor held is the stale one.
    expect(
      (
        await adminPatch(w, "cotijuba", UUID.a.draft, EDITORS.a, {
          version: 1,
          lat: 1,
        })
      ).status,
    ).toBe(200);
    const again = await adminPatch(w, "cotijuba", UUID.a.draft, EDITORS.a, {
      version: 1,
      lat: 2,
    });
    expect(again.status).toBe(409);
    expect(await auditRows(w)).toHaveLength(1);
    expect(
      (await body(await adminGet(w, "cotijuba", UUID.a.draft, EDITORS.a))).data,
    ).toMatchObject({
      version: 2,
      lat: 1,
    });
  });

  it("an identical patch is 200 with the row unchanged and no audit row", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const before = await body(
      await adminGet(w, "cotijuba", UUID.a.draft, EDITORS.a),
    );
    const countsBefore = await counts(w);
    const res = await adminPatch(w, "cotijuba", UUID.a.draft, EDITORS.a, {
      version: 1,
      slug: "editor-rascunho",
      lat: -1.2,
      source: "seed-A",
    });
    expect(res.status).toBe(200);
    expect(await body(res)).toEqual(before);
    expect(await auditRows(w)).toHaveLength(0);
    expect(await counts(w)).toEqual(countsBefore);
  });

  it("a missing id or another destination's id is 404 and nothing changes", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const before = await counts(w);
    for (const [slug, placeId, email] of [
      ["cotijuba", UUID.missing, EDITORS.a],
      ["cotijuba", UUID.b.draft, EDITORS.a],
      ["serra", UUID.a.draft, EDITORS.b],
    ] as const) {
      const res = await adminPatch(w, slug, placeId, email, {
        version: 1,
        lat: 1,
      });
      expect(res.status, `${slug}/${placeId}`).toBe(404);
      expect(await code(res)).toBe("not_found");
    }
    expect(await counts(w)).toEqual(before);
    expect(await auditRows(w)).toHaveLength(0);
  });

  it("a stored row the response cannot present is 404 before anything is written, as its GET is 404", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const w = await world();
      await seedAdminPlaces(w);
      const row = () =>
        w.stand
          .prepare("SELECT version, lat FROM places WHERE id = ?")
          .bind(UUID.a.partial)
          .first();
      expect(
        (await adminGet(w, "cotijuba", UUID.a.partial, EDITORS.a)).status,
      ).toBe(404);
      const before = await counts(w);
      // The version the row holds, and one it does not: neither is written.
      for (const version of [1, 2]) {
        const res = await adminPatch(w, "cotijuba", UUID.a.partial, EDITORS.a, {
          version,
          lat: 5,
        });
        expect(res.status, `version ${version}`).toBe(404);
        expect(await code(res), `version ${version}`).toBe("not_found");
      }
      expect(await counts(w)).toEqual(before);
      expect(await auditRows(w)).toHaveLength(0);
      expect(await row()).toEqual({ version: 1, lat: 0 });
    } finally {
      spy.mockRestore();
    }
  });

  it("a body with no field beside the version, without a version, or with a forbidden key is 400", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const before = await counts(w);
    for (const [name, data] of [
      ["the version alone", { version: 1 }],
      ["no version", { lat: 1 }],
      ["an empty body", {}],
      ["version 0", { version: 0, lat: 1 }],
      [
        "a destination in the body",
        { version: 1, lat: 1, destination_id: "d-b" },
      ],
      ["the status in the body", { version: 1, lat: 1, status: "published" }],
      ["the id in the body", { version: 1, id: UUID.b.draft }],
      ["an unknown key", { version: 1, lat: 1, owner: "x" }],
      ["a bad value", { version: 1, lat: 91 }],
      ["a slug of 101 characters", { version: 1, slug: "a".repeat(101) }],
      ["a partial entry", { version: 1, content: { en: { name: "N" } } }],
      [
        "the default locale machine translated",
        {
          version: 1,
          content: { en: { ...entry("N"), machineTranslated: true } },
        },
      ],
      ["not JSON", "{"],
      ["an array", []],
    ] as const) {
      const res = await adminPatch(
        w,
        "cotijuba",
        UUID.a.draft,
        EDITORS.a,
        data,
      );
      expect(res.status, name).toBe(400);
      expect(await code(res), name).toBe("bad_request");
    }
    expect(await counts(w)).toEqual(before);
  });

  it("a slug taken in the destination is 409 and an unknown category is 422; nothing changes", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const before = await counts(w);
    const taken = await adminPatch(w, "cotijuba", UUID.a.draft, EDITORS.a, {
      version: 1,
      slug: "praia",
    });
    expect(taken.status).toBe(409);
    expect(await code(taken)).toBe("conflict");
    const category = await adminPatch(w, "cotijuba", UUID.a.draft, EDITORS.a, {
      version: 1,
      category_id: "nope",
    });
    expect(category.status).toBe(422);
    expect(await code(category)).toBe("unprocessable");
    expect(await counts(w)).toEqual(before);
    expect(await auditRows(w)).toHaveLength(0);
  });

  it("of two patches with the same version exactly one wins", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    const statuses = await Promise.all(
      [1, 2].map((lat) =>
        adminPatch(w, "cotijuba", UUID.a.draft, EDITORS.a, { version: 1, lat }),
      ),
    );
    expect(statuses.map((res) => res.status).sort()).toEqual([200, 409]);
    expect(await auditRows(w)).toHaveLength(1);
    expect(
      (await body(await adminGet(w, "cotijuba", UUID.a.draft, EDITORS.a))).data,
    ).toMatchObject({ version: 2 });
  });

  it("an id that is not a UUID is 400, and other methods are 405 with Allow", async () => {
    const w = await world();
    const bad = await adminPatch(w, "cotijuba", "pa-draft", EDITORS.a, {
      version: 1,
      lat: 1,
    });
    expect(bad.status).toBe(400);
    for (const method of ["PUT", "DELETE"]) {
      const res = await w.get(DETAIL, {
        method: method as "GET",
        headers: { [TOKEN]: await w.token(EDITORS.a) },
      });
      expect(res.status, method).toBe(405);
      expect(res.headers.get("allow"), method).toBe("GET, HEAD, PATCH");
    }
    expect(await auditRows(w)).toHaveLength(0);
  });
});

describe("a destination that cannot be read once its role was granted", () => {
  it("is a fault on every place route, never an empty list or a 201", async () => {
    const w = await world();
    await seedAdminPlaces(w);
    // The role lookup still finds the grant; the destination row is gone.
    const real = createRepositoryContext({ DB: w.stand });
    const app = createApp({
      repo: {
        ...real,
        forDestination: (id) => {
          const repo = real.forDestination(id);
          return { ...repo, destination: { get: async () => null } };
        },
      },
      auth: w.auth,
      now: () => FIXED_NOW,
    });
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const headers = {
        [TOKEN]: await w.token(EDITORS.a),
        "content-type": "application/json",
      };
      const list = "/v1/admin/destinations/cotijuba/places";
      const detail = `${list}/${UUID.a.draft}`;
      const sends: [string, RequestInit][] = [
        [list, { headers }],
        [detail, { headers }],
        [list, { method: "POST", body: JSON.stringify(placeBody()), headers }],
        [
          detail,
          {
            method: "PATCH",
            body: JSON.stringify({ version: 1, lat: 1 }),
            headers,
          },
        ],
      ];
      for (const [path, init] of sends) {
        // Each request is its own invocation, as in production.
        w.stand.resetInvocation();
        const res = await app.request(path, init);
        const text = await res.text();
        expect(res.status, `${init.method ?? "GET"} ${path}`).toBe(500);
        expect(JSON.parse(text).error.code).toBe("internal_error");
        // The thrown message is developer text and stays out of the answer.
        expect(text).not.toMatch(/granted role|missing/);
        expect(res.headers.get("cache-control")).toBe("no-store");
      }
      // Nothing was written by the fault.
      expect(await auditRows(w)).toHaveLength(0);
    } finally {
      spy.mockRestore();
    }
  });
});
