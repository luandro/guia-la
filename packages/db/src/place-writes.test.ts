// 07-6a: editor place writes. Every write is one D1 batch that carries its
// audit row; a write that changes nothing writes no audit row; and a place
// never leaves its destination.
import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it } from "vitest";

import { abIds, AB_NOW, seedAB } from "./ab-fixture.test-helper";
import { orm } from "./d1";
import { resolveDestination, unwrapDestinationId } from "./destination-id";
import type { DestinationId } from "./destination-id";
import { applyMigrations } from "./migrate";
import { placeAuditGuard } from "./place-audit";
import { placeWrites } from "./place-writes";
import { forDestination } from "./repository";
import type { PlaceCreateInput, Repository, WriteActor } from "./repository";

const AT = new Date(AB_NOW);
const ACTOR: WriteActor = {
  role: "editor",
  actorId: "r1",
  route: "POST /v1/admin/destinations/:slug/places",
  at: AT,
};
/** Test-only: makes every audit insert fail, as a broken audit path would. */
const REFUSE =
  "CREATE TRIGGER refuse_audit BEFORE INSERT ON content_audit BEGIN SELECT RAISE(ABORT, 'audit refused'); END";
/** Test-only: every audit insert succeeds and writes no row. */
const SILENCE =
  "CREATE TRIGGER silence_audit BEFORE INSERT ON content_audit BEGIN SELECT RAISE(IGNORE); END";
/** Test-only: each audit row is removed as soon as it is written. */
const ERASE =
  "CREATE TRIGGER erase_audit AFTER INSERT ON content_audit BEGIN DELETE FROM content_audit WHERE id = NEW.id; END";

let d1: ReturnType<typeof createTestD1>;
let repoA: Repository;
let repoB: Repository;

const run = (sql: string, ...values: unknown[]) =>
  d1
    .prepare(sql)
    .bind(...values)
    .run();
type Loose = Record<string, unknown>;
const rows = async (sql: string, ...values: unknown[]) =>
  (
    await d1
      .prepare(sql)
      .bind(...values)
      .all()
  ).results as Loose[];
const stored = (id: string) => rows("SELECT * FROM places WHERE id = ?", id);
/** Every audit row, or the ones of one entity when an id is given. */
const audit = (id?: string) =>
  rows(
    "SELECT * FROM content_audit WHERE entity_id LIKE ? ORDER BY id",
    id ?? "%",
  );

const entry = (name: string) => ({
  name,
  summary: name + " summary",
  machineTranslated: false,
});
const INPUT: PlaceCreateInput = {
  slug: "novo",
  categoryId: abIds("a").category,
  lat: -1.5,
  lng: -48.5,
  content: { en: entry("NEW-PLACE-NAME") },
  source: "synthetic",
  sourceUrl: "https://example.invalid/novo",
  checkedAt: AT,
  license: "CC-BY-4.0",
};
const input = (over: Partial<PlaceCreateInput> = {}): PlaceCreateInput => ({
  ...INPUT,
  ...over,
});
const PLACE = abIds("a").place;

beforeEach(async () => {
  d1 = createTestD1();
  await applyMigrations(d1);
  const ab = await seedAB(d1);
  repoA = forDestination(d1, ab.a);
  repoB = forDestination(d1, ab.b);
  // Wrangler applies migrations outside any Worker invocation; give each test
  // body its own 50-request D1 budget (matches service-writes.test.ts).
  d1.resetInvocation();
});

describe("places.create", () => {
  it("creates a draft at version 1 with a server-generated id, and exactly one audit row", async () => {
    const result = await repoA.places.create(input(), ACTOR);
    expect(result).toMatchObject({
      ok: true,
      row: {
        slug: "novo",
        destinationId: abIds("a").destination,
        categoryId: abIds("a").category,
        status: "draft",
        version: 1,
        // The editor_roles.id of the grant that made the write.
        createdBy: "r1",
      },
    });
    const id = result.ok ? result.row.id : "";
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(await stored(id)).toHaveLength(1);
    expect(await audit()).toHaveLength(1);
    expect((await audit(id))[0]).toMatchObject({
      destination_id: abIds("a").destination,
      // The grant id of the editor who wrote, and the role beside it.
      editor: "r1",
      actor_role: "editor",
      entity_type: "place",
      entity_id: id,
      action: "create",
      route: ACTOR.route,
      occurred_at: AB_NOW,
      before_summary: null,
      after_summary: '{"version":1}',
      // Nothing of the place: the marker in both text columns, and the
      // write's own instant where the column cannot be NULL.
      source: "redacted",
      source_url: "https://redacted.invalid",
      checked_at: AB_NOW,
    });
  });

  it("the audit row keeps the role and no content, no email and no request text", async () => {
    await repoA.places.create(input(), { ...ACTOR, role: "admin" });
    const [row] = await audit();
    expect(row).toMatchObject({ actor_role: "admin" });
    // No entry text and no address anywhere in the row.
    const text = JSON.stringify(row);
    for (const part of ["NEW-PLACE-NAME", "@"]) {
      expect(text, part).not.toContain(part);
    }
  });

  it("a category of another destination is unknown_category, and nothing is written", async () => {
    await expect(
      repoA.places.create(input({ categoryId: abIds("b").category }), ACTOR),
    ).resolves.toEqual({ ok: false, reason: "unknown_category" });
    expect(
      await rows("SELECT id FROM places WHERE slug = 'novo'"),
    ).toHaveLength(0);
    expect(await audit()).toHaveLength(0);
  });

  it("a slug already used in the destination is slug_taken; the same slug is free elsewhere", async () => {
    await expect(
      repoA.places.create(input({ slug: "praia" }), ACTOR),
    ).resolves.toEqual({ ok: false, reason: "slug_taken" });
    expect(await audit()).toHaveLength(0);
    expect(
      await repoB.places.create(
        input({ categoryId: abIds("b").category }),
        ACTOR,
      ),
    ).toMatchObject({
      ok: true,
      row: { destinationId: abIds("b").destination },
    });
  });

  it("a failing audit insert rolls the place back", async () => {
    await run(REFUSE);
    await expect(repoA.places.create(input(), ACTOR)).rejects.toThrow(
      /audit refused/,
    );
    expect(
      await rows("SELECT id FROM places WHERE slug = 'novo'"),
    ).toHaveLength(0);
    expect(await audit()).toHaveLength(0);
  });

  it("gives two creations different ids", async () => {
    const one = await repoA.places.create(input({ slug: "um" }), ACTOR);
    const two = await repoA.places.create(input({ slug: "dois" }), ACTOR);
    expect(one.ok && two.ok && one.row.id !== two.row.id).toBe(true);
  });
});

describe("the audit row copies no value of the place", () => {
  /** Unique values a leak would show by, in every free-text field. */
  const SENTINELS = [
    "SENTINEL-SRC-7f3a",
    "SENTINEL-TOK-9c1e",
    "SENTINEL-NAME-5b2d",
    "SENTINEL-SUMMARY-e8f0",
  ];
  const markedText = {
    name: "SENTINEL-NAME-5b2d",
    summary: "SENTINEL-SUMMARY-e8f0",
  };
  const marked = input({
    source: "SENTINEL-SRC-7f3a",
    // Query key assembled so gitleaks does not read a key=value secret (T334).
    sourceUrl: `https://x.example/?${"tok" + "en"}=SENTINEL-TOK-9c1e`,
    content: { en: { ...markedText, machineTranslated: false } },
    // Not the instant of the write: were checked_at copied, it would show.
    checkedAt: new Date(AB_NOW + 3_600_000),
  });

  it("a create and an update that both store them leave none in the audit table", async () => {
    const created = await repoA.places.create(marked, ACTOR);
    expect(created.ok).toBe(true);
    // The patch writes the same sentinels into a second locale.
    const patched = await repoA.places.update(
      created.ok ? created.row.id : "",
      1,
      { content: { es: { ...markedText, machineTranslated: true } } },
      ACTOR,
    );
    expect(patched.ok).toBe(true);
    // The place holds them all.
    const place = JSON.stringify(
      await rows("SELECT * FROM places WHERE slug = 'novo'"),
    );
    for (const sentinel of SENTINELS) {
      expect(place, sentinel).toContain(sentinel);
    }
    // The audit table holds none, in any column of either row.
    const table = JSON.stringify(await audit());
    for (const sentinel of SENTINELS) {
      expect(table, sentinel).not.toContain(sentinel);
    }
    // What the provenance columns hold instead: the marker, and the write's
    // instant, never the place's own values.
    const marker = {
      source: "redacted",
      source_url: "https://redacted.invalid",
      checked_at: AB_NOW,
      occurred_at: AB_NOW,
    };
    expect(await audit()).toMatchObject([marker, marker]);
  });
});

describe("places.update", () => {
  it("bumps the version, returns the row and names the changed columns only", async () => {
    const result = await repoA.places.update(
      PLACE,
      1,
      // `source` is sent unchanged: it is not among the changed names.
      { lat: 10.5, source: "seed-a", content: { "pt-BR": entry("PT-NAME") } },
      ACTOR,
    );
    expect(result).toMatchObject({
      ok: true,
      changed: ["lat", "content"],
      row: {
        version: 2,
        lat: 10.5,
        // The merge is per locale: the English entry stays.
        content: { en: { name: "seed-a" }, "pt-BR": { name: "PT-NAME" } },
      },
    });
    expect(await stored(PLACE)).toMatchObject([
      { version: 2, lat: 10.5, destination_id: abIds("a").destination },
    ]);
    expect(await audit(PLACE)).toHaveLength(1);
    const [row] = await audit(PLACE);
    expect(row).toMatchObject({
      destination_id: abIds("a").destination,
      editor: "r1",
      actor_role: "editor",
      entity_type: "place",
      entity_id: PLACE,
      action: "update",
      route: ACTOR.route,
      occurred_at: AB_NOW,
      before_summary: '{"version":1}',
      after_summary:
        '{"version":2,"changed":["lat","content"],"locales":["pt-BR"]}',
    });
    // Names and versions only: no value before or after, no email.
    const text = JSON.stringify(row);
    for (const part of ["PT-NAME", "10.5", "@"]) {
      expect(text, part).not.toContain(part);
    }
  });

  it("a stale version is stale: nothing changes and no audit row is written", async () => {
    await expect(
      repoA.places.update(PLACE, 2, { lat: 1 }, ACTOR),
    ).resolves.toEqual({ ok: false, reason: "stale" });
    expect(await stored(PLACE)).toMatchObject([{ version: 1, lat: 0 }]);
    expect(await audit()).toHaveLength(0);
  });

  it("a missing id, and another destination's id, are not_found with nothing written", async () => {
    for (const id of ["no-such-place", abIds("b").place, "p-a' OR '1'='1"]) {
      await expect(
        repoA.places.update(id, 1, { lat: 1 }, ACTOR),
      ).resolves.toEqual({ ok: false, reason: "not_found" });
    }
    expect(await stored(abIds("b").place)).toMatchObject([
      { version: 1, lat: 0 },
    ]);
    expect(await audit()).toHaveLength(0);
  });

  it("an identical patch is a no-op: the row, its version and the audit table are unchanged", async () => {
    const before = (await stored(PLACE))[0];
    const result = await repoA.places.update(
      PLACE,
      1,
      {
        slug: "praia",
        lat: 0,
        lng: 0,
        source: "seed-a",
        content: {
          en: { name: "seed-a", summary: "s", machineTranslated: false },
        },
      },
      ACTOR,
    );
    expect(result).toMatchObject({
      ok: true,
      changed: [],
      row: { version: 1 },
    });
    expect((await stored(PLACE))[0]).toEqual(before);
    expect(await audit()).toHaveLength(0);
  });

  it("destination_id, created_by, id, status and version can never change", async () => {
    const smuggled = {
      lat: 1,
      destination_id: abIds("b").destination,
      created_by: "someone@example.org",
      id: "other",
      status: "published",
      version: 7,
    } as never;
    await expect(
      repoA.places.update(PLACE, 1, smuggled, ACTOR),
    ).rejects.toThrow(RangeError);
    expect((await stored(PLACE))[0]).toMatchObject({
      id: PLACE,
      destination_id: abIds("a").destination,
      created_by: null,
      status: "published",
      version: 1,
      lat: 0,
    });
    expect(await audit()).toHaveLength(0);
  });

  it("a failing audit insert rolls the update back", async () => {
    await run(REFUSE);
    await expect(
      repoA.places.update(PLACE, 1, { lat: 42 }, ACTOR),
    ).rejects.toThrow(/audit refused/);
    expect((await stored(PLACE))[0]).toMatchObject({ version: 1, lat: 0 });
    expect(await audit()).toHaveLength(0);
  });

  it("a slug taken in the destination, or a category of another destination, is refused and nothing changes", async () => {
    const taken = await repoA.places.create(input(), ACTOR);
    expect(taken.ok).toBe(true);
    const before = (await stored(PLACE))[0];
    await expect(
      repoA.places.update(PLACE, 1, { slug: "novo" }, ACTOR),
    ).resolves.toEqual({ ok: false, reason: "slug_taken" });
    await expect(
      repoA.places.update(PLACE, 1, { categoryId: abIds("b").category }, ACTOR),
    ).resolves.toEqual({ ok: false, reason: "unknown_category" });
    expect((await stored(PLACE))[0]).toEqual(before);
    // Only the create above is audited.
    expect(await audit()).toHaveLength(1);
  });

  it("of two updates with the same version exactly one wins and the other is stale", async () => {
    const results = await Promise.all([
      repoA.places.update(PLACE, 1, { lat: 1 }, ACTOR),
      repoA.places.update(PLACE, 1, { lat: 2 }, ACTOR),
    ]);
    expect(results.map((r) => (r.ok ? "ok" : r.reason)).sort()).toEqual([
      "ok",
      "stale",
    ]);
    expect((await stored(PLACE))[0]).toMatchObject({ version: 2 });
    expect(await audit(PLACE)).toHaveLength(1);
  });
});

describe("the audit row of a committed write", () => {
  it("is required: a batch that reports none is thrown on, never answered as a success", async () => {
    // The stand-in runs the real batch; the handle then reports its audit
    // statement as having written nothing, as a misreporting engine would.
    const lying = {
      prepare: (sql: string) => d1.prepare(sql),
      batch: async (statements: never[]) => {
        const out = await d1.batch(statements);
        return out.map((result, index) =>
          index === 1
            ? { ...result, meta: { ...result.meta, changes: 0 } }
            : result,
        );
      },
    } as never;
    const repo = forDestination(
      lying,
      (await resolveDestination(lying, "cotijuba"))!,
    );
    await expect(repo.places.create(input(), ACTOR)).rejects.toThrow(
      /audit row/,
    );
    await expect(
      repo.places.update(PLACE, 1, { lat: 5 }, ACTOR),
    ).rejects.toThrow(/audit row/);
    // The batches themselves committed; the caller sees a fault, not an ok.
    expect(
      await rows("SELECT id FROM places WHERE slug = 'novo'"),
    ).toHaveLength(1);
    expect(await stored(PLACE)).toMatchObject([{ version: 2, lat: 5 }]);
  });
});

describe("the row an update is merged from", () => {
  it("must be at the version the request expects: once another writer has moved the row on, the answer is stale and that writer's fields stay", async () => {
    const owner = unwrapDestinationId(
      (await resolveDestination(d1, "cotijuba"))!,
      d1,
    );
    const read = repoA.places.byId;
    let raced = false;
    // The pre-read answers the row as it is; the other writer commits right
    // after it and before the write, as a concurrent editor would.
    const writes = placeWrites(orm(d1), owner, async (id) => {
      const row = await read(id);
      if (!raced) {
        raced = true;
        const other = await repoA.places.update(
          PLACE,
          1,
          { lat: 7, content: { "pt-BR": entry("OTHER-WRITER") } },
          ACTOR,
        );
        expect(other.ok, "the other writer's update").toBe(true);
      }
      return row;
    });
    // The editor holds version 2, the one the other writer just made, while
    // the row the merge reads is still version 1.
    await expect(
      writes.update(PLACE, 2, { content: { es: entry("LATER-PATCH") } }, ACTOR),
    ).resolves.toEqual({ ok: false, reason: "stale" });
    // Nothing of the stale merge was written over the other writer. (A raw
    // read: the column holds the content as JSON text.)
    const row = (await stored(PLACE))[0];
    expect(row).toMatchObject({ version: 2, lat: 7 });
    const content = JSON.parse(String(row?.content)) as object;
    expect(content).toMatchObject({
      en: { name: "seed-a" },
      "pt-BR": { name: "OTHER-WRITER" },
    });
    expect(content).not.toHaveProperty("es");
    // Only the other writer is audited.
    expect(await audit(PLACE)).toHaveLength(1);
    expect((await audit(PLACE))[0]).toMatchObject({
      after_summary:
        '{"version":2,"changed":["lat","content"],"locales":["pt-BR"]}',
    });
  });

  it("a row not at the expected version is stale before any batch runs", async () => {
    let batches = 0;
    const spy = {
      prepare: (sql: string) => d1.prepare(sql),
      batch: (statements: never[]) => {
        batches += 1;
        return d1.batch(statements);
      },
    } as never;
    const repo = forDestination(
      spy,
      (await resolveDestination(spy, "cotijuba"))!,
    );
    await expect(
      repo.places.update(PLACE, 2, { lat: 5 }, ACTOR),
    ).resolves.toEqual({ ok: false, reason: "stale" });
    expect(batches, "batches run for a stale version").toBe(0);
    expect((await stored(PLACE))[0]).toMatchObject({ version: 1, lat: 0 });
    expect(await audit()).toHaveLength(0);
  });
});

describe("a concurrent writer that writes no audit row", () => {
  it("advancing the version between the read and the batch is stale, never a 500", async () => {
    const owner = unwrapDestinationId(
      (await resolveDestination(d1, "cotijuba"))!,
      d1,
    );
    const read = repoA.places.byId;
    let raced = false;
    const writes = placeWrites(orm(d1), owner, async (id) => {
      const row = await read(id);
      if (!raced) {
        raced = true;
        // A future importer: it advances the place and writes no audit row.
        await run(
          "UPDATE places SET version = version + 1 WHERE id = ?",
          PLACE,
        );
      }
      return row;
    });
    await expect(writes.update(PLACE, 1, { lat: 5 }, ACTOR)).resolves.toEqual({
      ok: false,
      reason: "stale",
    });
    // The importer's row stands, untouched by the lost write.
    expect(await stored(PLACE)).toMatchObject([{ version: 2, lat: 0 }]);
    expect(await audit(PLACE)).toHaveLength(0);
  });
});

describe("a write whose audit row is not written", () => {
  /**
   * An older audit row of the same place with plain-text summaries, as a row
   * written outside the API may be: the guard must read past it.
   */
  const legacy = () =>
    run(
      "INSERT INTO content_audit (destination_id, source, source_url, checked_at, editor, entity_type, entity_id, action, occurred_at, route, before_summary, after_summary) VALUES (?, 'seed-a', 'https://example.invalid/legacy', ?, 'redacted', 'place', ?, 'update', ?, 'PATCH /v1/legacy', 'old', 'new')",
      abIds("a").destination,
      AB_NOW,
      PLACE,
      AB_NOW,
    );
  for (const [how, trigger, undo] of [
    [
      "an audit insert that writes no row",
      SILENCE,
      "DROP TRIGGER silence_audit",
    ],
    [
      "an audit row removed as it is written",
      ERASE,
      "DROP TRIGGER erase_audit",
    ],
  ] as const) {
    it(`${how}: the batch itself fails and the create is rolled back`, async () => {
      await run(trigger);
      await expect(repoA.places.create(input(), ACTOR)).rejects.toThrow(
        /malformed JSON/i,
      );
      expect(
        await rows("SELECT id FROM places WHERE slug = 'novo'"),
      ).toHaveLength(0);
      expect(await audit()).toHaveLength(0);
      // Control: once audit rows are written again, the same create commits
      // with its row.
      await run(undo);
      await expect(repoA.places.create(input(), ACTOR)).resolves.toMatchObject({
        ok: true,
      });
      expect(await audit()).toHaveLength(1);
    });

    it(`${how}: the batch itself fails and the update is rolled back, older plain-text audit rows notwithstanding`, async () => {
      await legacy();
      await run(trigger);
      await expect(
        repoA.places.update(PLACE, 1, { lat: 42 }, ACTOR),
      ).rejects.toThrow(/malformed JSON/i);
      expect((await stored(PLACE))[0]).toMatchObject({ version: 1, lat: 0 });
      expect(await audit(PLACE)).toHaveLength(1);
      // Control: the same update commits once audit rows are written again.
      await run(undo);
      await expect(
        repoA.places.update(PLACE, 1, { lat: 42 }, ACTOR),
      ).resolves.toMatchObject({ ok: true });
      expect((await stored(PLACE))[0]).toMatchObject({ version: 2, lat: 42 });
      expect(await audit(PLACE)).toHaveLength(2);
    });
  }

  it("a historical audit row naming the new version does not stand in for this batch's own", async () => {
    // A row written outside the API (or by a batch that rolled back) already
    // names version 2: only this batch's own audit row may satisfy the guard.
    await run(
      "INSERT INTO content_audit (destination_id, source, source_url, checked_at, editor, entity_type, entity_id, action, occurred_at, route, before_summary, after_summary) VALUES (?, 'seed-a', 'https://example.invalid/legacy', ?, 'redacted', 'place', ?, 'update', ?, 'PATCH /v1/legacy', 'old', '{\"version\":2}')",
      abIds("a").destination,
      AB_NOW,
      PLACE,
      AB_NOW,
    );
    await run(SILENCE);
    await expect(
      repoA.places.update(PLACE, 1, { lat: 42 }, ACTOR),
    ).rejects.toThrow(/malformed JSON/i);
    // The whole batch rolled back: the place and the historical row stand.
    expect((await stored(PLACE))[0]).toMatchObject({ version: 1, lat: 0 });
    expect(await audit(PLACE)).toHaveLength(1);
    await run("DROP TRIGGER silence_audit");
  });
});

describe("translation review (07-6b)", () => {
  it("marks a replacement summary when only the name is reviewed", async () => {
    const created = await repoA.places.create(
      input({ content: { en: entry("original") } }),
      ACTOR,
    );
    if (!created.ok) throw new Error("seed failed");
    const id = created.row.id;
    const replacement = {
      name: "reviewed name",
      summary: "machine translated replacement",
      machineTranslated: true,
    };
    const result = await repoA.places.update(
      id,
      1,
      { content: { en: replacement } },
      ACTOR,
      [],
      { en: ["name"] },
    );
    expect(result.ok).toBe(true);
    const expected = {
      name: replacement.name,
      summary: replacement.summary,
      machineTranslated: true,
      machineTranslatedFields: { name: false, summary: true },
    };
    expect
      .soft(JSON.parse(String((await stored(id))[0]!.content)).en)
      .toMatchObject(expected);
    if (result.ok) expect.soft(result.row.content.en).toMatchObject(expected);
  });

  const translated = {
    name: "TRANS",
    summary: "TRANS summary",
    machineTranslated: true,
  };
  const contentOf = async (id: string) =>
    JSON.parse(
      String(
        (await rows("SELECT content FROM places WHERE id = ?", id))[0]!.content,
      ),
    ) as Record<string, { machineTranslated: boolean; name: string }>;
  const seed = async () => {
    const created = await repoA.places.create(
      input({ content: { en: entry("BASE"), "pt-BR": translated } }),
      ACTOR,
    );
    if (!created.ok) throw new Error("seed failed");
    return created.row.id;
  };

  it("keeps the flag when the patch edits a translation without reviewing it", async () => {
    const id = await seed();
    await expect(
      repoA.places.update(
        id,
        1,
        { content: { "pt-BR": { ...translated, name: "EDITED" } } },
        ACTOR,
      ),
    ).resolves.toMatchObject({ ok: true });
    expect(await contentOf(id)).toMatchObject({
      "pt-BR": { name: "EDITED", machineTranslated: true },
    });
  });

  it("clears only the locale the request reviewed", async () => {
    const id = await seed();
    await expect(
      repoA.places.update(
        id,
        1,
        {
          content: {
            "pt-BR": {
              ...translated,
              name: "REVIEWED",
              machineTranslated: false,
            },
          },
        },
        ACTOR,
        ["pt-BR"],
      ),
    ).resolves.toMatchObject({ ok: true });
    expect(await contentOf(id)).toMatchObject({
      en: { machineTranslated: false },
      "pt-BR": { name: "REVIEWED", machineTranslated: false },
    });
    // The audit says which locale was reviewed, and keeps no email.
    expect((await audit(id)).at(-1)).toMatchObject({
      after_summary:
        '{"version":2,"changed":["content"],"locales":["pt-BR"],"reviewed":["pt-BR"]}',
    });
  });

  it("editing the default locale leaves other locales flagged", async () => {
    const id = await seed();
    await expect(
      repoA.places.update(id, 1, { content: { en: entry("NEW BASE") } }, ACTOR),
    ).resolves.toMatchObject({ ok: true });
    expect(await contentOf(id)).toMatchObject({
      en: { name: "NEW BASE" },
      "pt-BR": { machineTranslated: true },
    });
  });

  it("stores a sent locale's explicit flag: false clears it and true raises it", async () => {
    const id = await seed();
    await repoA.places.update(
      id,
      1,
      { content: { "pt-BR": { ...translated, machineTranslated: false } } },
      ACTOR,
    );
    expect(await contentOf(id)).toMatchObject({
      en: { machineTranslated: false },
      "pt-BR": { machineTranslated: false },
    });
    await repoA.places.update(
      id,
      2,
      { content: { "pt-BR": translated } },
      ACTOR,
    );
    expect(await contentOf(id)).toMatchObject({
      en: { machineTranslated: false },
      "pt-BR": { machineTranslated: true },
    });
  });

  it("reviewed clears a locale the patch does not send, and the audit keeps codes only", async () => {
    const id = await seed();
    await expect(
      repoA.places.update(id, 1, {}, ACTOR, ["pt-BR"]),
    ).resolves.toMatchObject({ ok: true });
    expect(await contentOf(id)).toMatchObject({
      en: { machineTranslated: false },
      "pt-BR": { machineTranslated: false },
    });
    const row = (await audit(id)).at(-1);
    expect(row).toMatchObject({
      after_summary:
        '{"version":2,"changed":["content"],"locales":["pt-BR"],"reviewed":["pt-BR"]}',
    });
    expect(JSON.stringify(row)).not.toContain("TRANS");
  });

  it("a scalar patch and a review name every changed field and the reviewed locale", async () => {
    const id = await seed();
    await expect(
      repoA.places.update(id, 1, { lat: 1 }, ACTOR, ["pt-BR"]),
    ).resolves.toMatchObject({ ok: true });
    expect(
      (await rows("SELECT lat FROM places WHERE id = ?", id))[0],
    ).toMatchObject({ lat: 1 });
    expect(await contentOf(id)).toMatchObject({
      "pt-BR": { machineTranslated: false },
    });
    expect((await audit(id)).at(-1)).toMatchObject({
      after_summary:
        '{"version":2,"changed":["lat","content"],"locales":["pt-BR"],"reviewed":["pt-BR"]}',
    });
  });

  it("refuses a reviewed locale neither stored nor sent", async () => {
    const id = await seed();
    const before = (await audit(id)).length;
    await expect(repoA.places.update(id, 1, {}, ACTOR, ["es"])).rejects.toThrow(
      RangeError,
    );
    expect(await contentOf(id)).toMatchObject({
      en: { machineTranslated: false },
      "pt-BR": { machineTranslated: true },
    });
    expect(await audit(id)).toHaveLength(before);
  });

  it("the audit names the locale codes a patch changed, never their text", async () => {
    const id = await seed();
    await expect(
      repoA.places.update(id, 1, { content: { es: entry("SPANISH") } }, ACTOR),
    ).resolves.toMatchObject({ ok: true });
    const row = (await audit(id)).at(-1);
    expect(row).toMatchObject({
      after_summary: '{"version":2,"changed":["content"],"locales":["es"]}',
    });
    expect(JSON.stringify(row)).not.toContain("SPANISH");
  });

  it("refuses a reviewed locale outside the supported set", async () => {
    const id = await seed();
    const before = (await audit(id)).length;
    await expect(repoA.places.update(id, 1, {}, ACTOR, ["xx"])).rejects.toThrow(
      RangeError,
    );
    expect(await contentOf(id)).toMatchObject({
      "pt-BR": { machineTranslated: true },
    });
    expect(await audit(id)).toHaveLength(before);
  });

  it("refuses a locale both sent machine translated and reviewed", async () => {
    const id = await seed();
    const before = (await audit(id)).length;
    await expect(
      repoA.places.update(id, 1, { content: { "pt-BR": translated } }, ACTOR, [
        "pt-BR",
      ]),
    ).rejects.toThrow(RangeError);
    expect(await contentOf(id)).toMatchObject({
      "pt-BR": { machineTranslated: true },
    });
    expect(await audit(id)).toHaveLength(before);
  });
});

describe("the batch guard", () => {
  /** The rows the guard reads for this place, version and token. */
  const guarded = async (token: string) => {
    const q = placeAuditGuard(
      orm(d1),
      abIds("a").destination,
      PLACE,
      2,
      token,
    ).toSQL();
    return (
      await d1
        .prepare(q.sql)
        .bind(...q.params)
        .all()
    ).results;
  };
  const audit = (
    destination: string,
    type: string,
    id: string,
    token: string,
  ) =>
    run(
      "INSERT INTO content_audit (destination_id, source, source_url, checked_at, editor, entity_type, entity_id, action, occurred_at, write_token) VALUES (?, 'seed-a', 'https://example.invalid/legacy', ?, 'redacted', ?, ?, 'update', ?, ?)",
      destination,
      AB_NOW,
      type,
      id,
      AB_NOW,
      token,
    );

  it("matches this write's audit row by token and by destination, entity type and id", async () => {
    await run(
      "UPDATE places SET version = 2, write_token = 'tok-guard' WHERE id = ?",
      PLACE,
    );
    // The guard is a SELECT whose row fails the batch: a refusal is the
    // malformed-JSON error, a satisfied guard answers no rows.
    const refused = (token: string, why?: string) =>
      expect(guarded(token), why).rejects.toThrow(/malformed JSON/i);
    // No audit row yet: refused.
    await refused("tok-guard");
    // A row with the same token but another destination, type or id is not
    // this write's, and must not stand in for it.
    for (const [destination, type, id] of [
      [abIds("b").destination, "place", PLACE],
      [abIds("a").destination, "media", PLACE],
      [abIds("a").destination, "place", "other-place"],
    ] as [string, string, string][]) {
      await audit(destination, type, id, "tok-guard");
      await refused("tok-guard", `${destination} ${type} ${id}`);
      await run("DELETE FROM content_audit WHERE write_token = 'tok-guard'");
    }
    // This write's own row satisfies it.
    await audit(abIds("a").destination, "place", PLACE, "tok-guard");
    await expect(guarded("tok-guard")).resolves.toEqual([]);
  });

  it("reads content_audit through its write-token index", async () => {
    const q = placeAuditGuard(
      orm(d1),
      abIds("a").destination,
      PLACE,
      1,
      "tok-plan",
    ).toSQL();
    const plan = (
      await d1
        .prepare("EXPLAIN QUERY PLAN " + q.sql)
        .bind(...q.params)
        .all()
    ).results as { detail: string }[];
    expect(plan.map((row) => row.detail).join("\n")).toContain(
      "content_audit_write_token_idx",
    );
  });
});

describe("a malformed write is refused before any query", () => {
  let prepared = 0;
  let spy: typeof d1;
  let handle: DestinationId;
  // Handles are bound to the issuing db, so the handle is issued through the spy.
  beforeEach(async () => {
    spy = {
      prepare: (sql: string) => {
        prepared += 1;
        return d1.prepare(sql);
      },
      batch: (s: never[]) => d1.batch(s),
    } as never;
    handle = (await resolveDestination(spy, "cotijuba"))!;
    prepared = 0;
  });

  type Call = (r: Repository) => Promise<unknown>;
  const bad: [string, Call][] = [
    ["create: empty slug", (r) => r.places.create(input({ slug: "" }), ACTOR)],
    [
      "create: too long a slug",
      (r) => r.places.create(input({ slug: "a".repeat(201) }), ACTOR),
    ],
    ["create: lat 91", (r) => r.places.create(input({ lat: 91 }), ACTOR)],
    ["create: lng -181", (r) => r.places.create(input({ lng: -181 }), ACTOR)],
    ["create: NaN lat", (r) => r.places.create(input({ lat: NaN }), ACTOR)],
    [
      "create: lat as text",
      (r) => r.places.create(input({ lat: "1" as never }), ACTOR),
    ],
    [
      "create: blank source",
      (r) => r.places.create(input({ source: "   " }), ACTOR),
    ],
    [
      "create: blank license",
      (r) => r.places.create(input({ license: "" }), ACTOR),
    ],
    [
      "create: empty content",
      (r) => r.places.create(input({ content: {} }), ACTOR),
    ],
    [
      "create: unknown locale",
      (r) =>
        r.places.create(input({ content: { xx: entry("x") } as never }), ACTOR),
    ],
    [
      "create: partial entry",
      (r) =>
        r.places.create(
          input({ content: { en: { name: "x" } as never } }),
          ACTOR,
        ),
    ],
    [
      "create: empty category",
      (r) => r.places.create(input({ categoryId: "" }), ACTOR),
    ],
    [
      "create: checked_at before the epoch",
      (r) => r.places.create(input({ checkedAt: new Date(-1) }), ACTOR),
    ],
    [
      "create: checked_at as text",
      (r) =>
        r.places.create(input({ checkedAt: "2026-12-06" as never }), ACTOR),
    ],
    [
      "create: destination_id in the input",
      (r) =>
        r.places.create({ ...input(), destination_id: "d-b" } as never, ACTOR),
    ],
    ["update: version 0", (r) => r.places.update(PLACE, 0, { lat: 1 }, ACTOR)],
    [
      "update: version 1.5",
      (r) => r.places.update(PLACE, 1.5, { lat: 1 }, ACTOR),
    ],
    [
      "update: version NaN",
      (r) => r.places.update(PLACE, NaN, { lat: 1 }, ACTOR),
    ],
    ["update: an empty patch", (r) => r.places.update(PLACE, 1, {}, ACTOR)],
    ["update: empty id", (r) => r.places.update("", 1, { lat: 1 }, ACTOR)],
    [
      "update: version in the patch",
      (r) => r.places.update(PLACE, 1, { version: 2 } as never, ACTOR),
    ],
    [
      "actor: a role that does not exist",
      (r) => r.places.create(input(), { ...ACTOR, role: "owner" as never }),
    ],
    [
      "actor: empty route",
      (r) => r.places.create(input(), { ...ACTOR, route: "" }),
    ],
    [
      "actor: no instant",
      (r) => r.places.create(input(), { ...ACTOR, at: new Date(NaN) }),
    ],
  ];
  for (const [name, call] of bad) {
    it(name + " is refused and no statement is prepared", async () => {
      await expect(call(forDestination(spy, handle))).rejects.toThrow(
        RangeError,
      );
      expect(prepared).toBe(0);
      expect(await audit()).toHaveLength(0);
    });
  }
  it("the spy handle is real: a valid write reaches the database", async () => {
    const r = forDestination(spy, handle);
    expect(
      await r.places.create(input({ slug: "valido" }), ACTOR),
    ).toMatchObject({ ok: true });
    expect(prepared).toBeGreaterThan(0);
  });
});
