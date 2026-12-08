// 07-6b: publish and unpublish are place writes like create and update: one
// batch, an audit row that cannot be separated from the mutation, a version
// guard, and a status transition that only goes one way at a time.
import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it } from "vitest";

import { abIds, AB_NOW, seedAB } from "./ab-fixture.test-helper";
import { applyMigrations } from "./migrate";
import { forDestination } from "./repository";
import type { Repository, WriteActor } from "./repository";

const AT = new Date(AB_NOW);
const ACTOR: WriteActor = {
  // An admin of the destination: the state transitions themselves are the
  // subject here; the owner tests below use editor actors.
  role: "admin",
  actorId: "r1",
  route: "POST /v1/admin/destinations/:slug/places/:placeId/publish",
  at: AT,
};
/** An editor grant: the place's created_by is the only thing that may let it write. */
const ED: WriteActor = { ...ACTOR, role: "editor", actorId: "r1" };

/** Test-only: every audit insert succeeds and writes no row. */
const SILENCE =
  "CREATE TRIGGER silence_audit BEFORE INSERT ON content_audit BEGIN SELECT RAISE(IGNORE); END";

let d1: ReturnType<typeof createTestD1>;
let repoA: Repository;
let handle: Awaited<ReturnType<typeof seedAB>>;

const rows = async (sql: string, ...values: unknown[]) =>
  (
    await d1
      .prepare(sql)
      .bind(...values)
      .all()
  ).results as Record<string, unknown>[];
const place = (id = abIds("a").place) =>
  rows("SELECT status, version, created_by FROM places WHERE id = ?", id);
const audit = (id?: string) =>
  rows(
    "SELECT * FROM content_audit WHERE entity_id LIKE ? ORDER BY id",
    id ?? "%",
  );

beforeEach(async () => {
  d1 = createTestD1();
  await applyMigrations(d1);
  handle = await seedAB(d1);
  // seedAB seeds published places; the transition tests need a draft.
  await d1
    .prepare("UPDATE places SET status = 'draft' WHERE id = ?")
    .bind(abIds("a").place)
    .run();
  repoA = forDestination(d1, handle.a);
});

describe("places.publish", () => {
  it("publishes a draft at the next version, with one publish audit row", async () => {
    const result = await repoA.places.publish(abIds("a").place, 1, ACTOR);
    expect(result).toMatchObject({
      ok: true,
      row: { id: abIds("a").place, status: "published", version: 2 },
    });
    expect(await place()).toEqual([
      { status: "published", version: 2, created_by: null },
    ]);
    expect(await audit(abIds("a").place)).toMatchObject([
      {
        editor: "redacted",
        actor_role: "admin",
        entity_type: "place",
        action: "publish",
        route: ACTOR.route,
        before_summary: '{"version":1,"status":"draft"}',
        after_summary:
          '{"version":2,"status":"published","changed":["status"]}',
      },
    ]);
    expect(JSON.stringify(await audit())).not.toContain("@");
  });

  it("a stale version is refused and writes no audit row", async () => {
    await expect(
      repoA.places.publish(abIds("a").place, 9, ACTOR),
    ).resolves.toEqual({ ok: false, reason: "stale" });
    expect(await place()).toEqual([
      { status: "draft", version: 1, created_by: null },
    ]);
    expect(await audit()).toHaveLength(0);
  });

  it("a repeat at the current version is a no-op: the row unchanged, no audit row", async () => {
    await d1
      .prepare("UPDATE places SET status = 'published' WHERE id = ?")
      .bind(abIds("a").place)
      .run();
    await expect(
      repoA.places.publish(abIds("a").place, 1, ACTOR),
    ).resolves.toMatchObject({
      ok: true,
      row: { id: abIds("a").place, status: "published", version: 1 },
      changed: [],
    });
    expect(await place()).toEqual([
      { status: "published", version: 1, created_by: null },
    ]);
    expect(await audit()).toHaveLength(0);
  });

  it("another destination's place is not found", async () => {
    await expect(
      repoA.places.publish(abIds("b").place, 1, ACTOR),
    ).resolves.toEqual({ ok: false, reason: "not_found" });
    expect(
      await rows("SELECT status FROM places WHERE id = ?", abIds("b").place),
    ).toEqual([{ status: "published" }]);
  });

  it("a silenced audit insert fails the batch and rolls the publish back", async () => {
    await d1.exec(SILENCE);
    await expect(
      repoA.places.publish(abIds("a").place, 1, ACTOR),
    ).rejects.toThrow(/malformed JSON/i);
    expect(await place()).toEqual([
      { status: "draft", version: 1, created_by: null },
    ]);
    expect(await audit()).toHaveLength(0);
  });
});

describe("places.unpublish", () => {
  it("takes a published place back to draft, with one unpublish audit row", async () => {
    await d1
      .prepare("UPDATE places SET status = 'published' WHERE id = ?")
      .bind(abIds("a").place)
      .run();
    const result = await repoA.places.unpublish(abIds("a").place, 1, ACTOR);
    expect(result).toMatchObject({
      ok: true,
      row: { status: "draft", version: 2 },
    });
    expect(await audit(abIds("a").place)).toMatchObject([
      {
        action: "unpublish",
        after_summary: '{"version":2,"status":"draft","changed":["status"]}',
      },
    ]);
  });

  it("a repeat at the current version is a no-op: the row unchanged, no audit row", async () => {
    await d1
      .prepare("UPDATE places SET status = 'draft' WHERE id = ?")
      .bind(abIds("a").place)
      .run();
    await expect(
      repoA.places.unpublish(abIds("a").place, 1, ACTOR),
    ).resolves.toMatchObject({
      ok: true,
      row: { id: abIds("a").place, status: "draft", version: 1 },
      changed: [],
    });
    expect(await place()).toEqual([
      { status: "draft", version: 1, created_by: null },
    ]);
    expect(await audit()).toHaveLength(0);
  });
});

describe("who may change a place's state", () => {
  it("an editor cannot publish a place they did not create (a NULL owner included)", async () => {
    await expect(
      repoA.places.publish(abIds("a").place, 1, ED),
    ).resolves.toEqual({ ok: false, reason: "not_owner" });
    await d1
      .prepare("UPDATE places SET created_by = 'r3' WHERE id = ?")
      .bind(abIds("a").place)
      .run();
    await expect(
      repoA.places.publish(abIds("a").place, 1, ED),
    ).resolves.toEqual({ ok: false, reason: "not_owner" });
    expect(await place()).toEqual([
      { status: "draft", version: 1, created_by: "r3" },
    ]);
    expect(await audit()).toHaveLength(0);
  });

  it("an editor may publish a place whose created_by is their grant", async () => {
    await d1
      .prepare("UPDATE places SET created_by = 'r1' WHERE id = ?")
      .bind(abIds("a").place)
      .run();
    await expect(
      repoA.places.publish(abIds("a").place, 1, ED),
    ).resolves.toMatchObject({
      ok: true,
      row: { status: "published", version: 2 },
    });
  });

  it("an admin may change any place's state, NULL owner or not", async () => {
    await expect(
      repoA.places.publish(abIds("a").place, 1, ACTOR),
    ).resolves.toMatchObject({
      ok: true,
      row: { status: "published", version: 2, createdBy: null },
    });
  });
});
