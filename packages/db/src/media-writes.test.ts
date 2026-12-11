// 07-6b: media registration is metadata only (no upload until 07-7): one
// batch with its audit row, a composite foreign key that keeps a media row in
// its place's destination, and a draft that no public route serves yet.
import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it } from "vitest";

import { abIds, AB_NOW, seedAB } from "./ab-fixture.test-helper";
import { applyMigrations } from "./migrate";
import { forDestination } from "./repository";
import type { MediaCreateInput, Repository, WriteActor } from "./repository";

const AT = new Date(AB_NOW);
const ACTOR: WriteActor = {
  role: "editor",
  actorId: "r1",
  route: "POST /v1/admin/destinations/:slug/places/:placeId/media",
  at: AT,
};
const INPUT: MediaCreateInput = {
  placeId: abIds("a").place,
  storageKey: "media/praia.jpg",
  attribution: "A photographer",
  rightsNote: "CC-BY-4.0, credited",
  alt: { en: { text: "the beach", machineTranslated: false } },
  source: "synthetic",
  sourceUrl: "https://example.invalid/media",
  checkedAt: AT,
  license: "CC-BY-4.0",
};
const input = (over: Partial<MediaCreateInput> = {}): MediaCreateInput => ({
  ...INPUT,
  ...over,
});

/** Test-only: every audit insert succeeds and writes no row. */
const SILENCE =
  "CREATE TRIGGER silence_audit BEFORE INSERT ON content_audit BEGIN SELECT RAISE(IGNORE); END";

let d1: ReturnType<typeof createTestD1>;
let handle: Awaited<ReturnType<typeof seedAB>>;
let repoA: Repository;
let repoB: Repository;

const rows = async (sql: string, ...values: unknown[]) =>
  (
    await d1
      .prepare(sql)
      .bind(...values)
      .all()
  ).results as Record<string, unknown>[];
const media = () => rows("SELECT * FROM media ORDER BY id");
const audit = () =>
  rows("SELECT * FROM content_audit WHERE entity_type = 'media' ORDER BY id");

beforeEach(async () => {
  d1 = createTestD1();
  await applyMigrations(d1);
  handle = await seedAB(d1);
  repoA = forDestination(d1, handle.a);
  repoB = forDestination(d1, handle.b);
  // The fixture's own media row would hide a new one in a count.
  await d1.prepare("DELETE FROM media").run();
});

describe("media.create", () => {
  it("registers a draft with a server id and exactly one audit row", async () => {
    const result = await repoA.media.create(input(), ACTOR);
    expect(result.ok).toBe(true);
    const row = result.ok ? result.row : null;
    expect(row).toMatchObject({
      destinationId: abIds("a").destination,
      placeId: abIds("a").place,
      storageKey: INPUT.storageKey,
      attribution: INPUT.attribution,
      rightsNote: INPUT.rightsNote,
      alt: INPUT.alt,
      license: INPUT.license,
      // 07-7 publishes media; until then a registration is a draft.
      status: "draft",
    });
    expect(row?.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    expect(await media()).toHaveLength(1);
    expect(await audit()).toMatchObject([
      {
        destination_id: abIds("a").destination,
        editor: "redacted",
        actor_role: "editor",
        entity_type: "media",
        entity_id: row?.id,
        action: "create",
        route: ACTOR.route,
        before_summary: null,
        after_summary: '{"status":"draft"}',
      },
    ]);
    expect(JSON.stringify(await audit())).not.toContain("@");
  });

  it("a place of another destination is unknown_place, and nothing is written", async () => {
    await expect(
      repoA.media.create(input({ placeId: abIds("b").place }), ACTOR),
    ).resolves.toEqual({ ok: false, reason: "unknown_place" });
    expect(await media()).toHaveLength(0);
    expect(await audit()).toHaveLength(0);
  });

  it("the same place id is registered in its own destination", async () => {
    await expect(
      repoB.media.create(input({ placeId: abIds("b").place }), ACTOR),
    ).resolves.toMatchObject({
      ok: true,
      row: { destinationId: abIds("b").destination },
    });
  });

  it("a silenced audit insert fails the batch and rolls the media row back", async () => {
    await d1.exec(SILENCE);
    await expect(repoA.media.create(input(), ACTOR)).rejects.toThrow(
      /malformed JSON/i,
    );
    expect(await media()).toHaveLength(0);
  });

  it("refuses values the database would not store, before any query", async () => {
    for (const bad of [
      { attribution: " " },
      { attribution: "\t" },
      { rightsNote: "\u00a0" },
      { source: "\t" },
      { license: "\u00a0" },
      { sourceUrl: "ftp://example.invalid/x" },
      { checkedAt: new Date(0) },
      { alt: { xx: { text: "x", machineTranslated: false } } },
      { storageKey: "../x" },
      { storageKey: "photos/../c.jpg" },
      { storageKey: "a//b" },
      { storageKey: "photos/" },
      { storageKey: "a/./b" },
      { storageKey: "a/." },
      { storageKey: "https://x" },
      { storageKey: "Upper.jpg" },
      { storageKey: "a".repeat(256) },
    ]) {
      await expect(
        repoA.media.create(input(bad as never), ACTOR),
      ).rejects.toThrow(RangeError);
    }
    expect(await media()).toHaveLength(0);
    expect(await audit()).toHaveLength(0);
  });

  it("a missing place is unknown_place, inserted by no row", async () => {
    await expect(
      repoA.media.create(input({ placeId: "no-such-place" }), ACTOR),
    ).resolves.toEqual({ ok: false, reason: "unknown_place" });
    expect(await media()).toHaveLength(0);
    expect(await audit()).toHaveLength(0);
  });
});
