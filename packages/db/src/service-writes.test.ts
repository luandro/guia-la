// 08-5c: editor local service writes. Every write is one D1 batch that carries
// its audit row, a contact is never published without consent, and a service
// never leaves its destination.
import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it } from "vitest";

import { abIds, AB_NOW, seedAB } from "./ab-fixture.test-helper";
import { applyMigrations } from "./migrate";
import { forDestination } from "./repository";
import type { Repository, ServiceCreateInput, WriteActor } from "./repository";

const AT = new Date(AB_NOW);
const EDITOR: WriteActor = {
  role: "editor",
  actorId: "r1",
  route: "POST /v1/admin/destinations/:slug/services",
  at: AT,
};
const OTHER: WriteActor = { ...EDITOR, actorId: "r9" };
const ADMIN: WriteActor = { ...EDITOR, role: "admin", actorId: "r2" };
const SILENCE =
  "CREATE TRIGGER silence_audit BEFORE INSERT ON content_audit BEGIN SELECT RAISE(IGNORE); END";

let d1: ReturnType<typeof createTestD1>;
let repoA: Repository;
let repoB: Repository;

type Loose = Record<string, unknown>;
const rows = async (sql: string, ...values: unknown[]) =>
  (
    await d1
      .prepare(sql)
      .bind(...values)
      .all()
  ).results as Loose[];
const audit = (id: string) =>
  rows("SELECT * FROM content_audit WHERE entity_id = ? ORDER BY id", id);

const entry = (name: string, machineTranslated = false) => ({
  name,
  summary: name + " summary",
  machineTranslated,
});
const input = (over: Partial<ServiceCreateInput> = {}): ServiceCreateInput => ({
  slug: "moto-novo",
  placeId: abIds("a").place,
  content: { en: entry("NEW-SERVICE-NAME") },
  contactPhone: "(00) 0000-0001",
  contactEmail: null,
  contactConsent: true,
  publishContact: true,
  source: "synthetic",
  sourceUrl: "https://example.invalid/moto",
  checkedAt: AT,
  license: "CC-BY-4.0",
  ...over,
});

beforeEach(async () => {
  d1 = createTestD1();
  await applyMigrations(d1);
  const ab = await seedAB(d1);
  repoA = forDestination(d1, ab.a);
  repoB = forDestination(d1, ab.b);
  d1.resetInvocation();
});

async function created(over: Partial<ServiceCreateInput> = {}) {
  const result = await repoA.localServices.create(input(over), EDITOR);
  if (!result.ok) throw new Error("create refused: " + result.reason);
  return result.row;
}

describe("localServices.create", () => {
  it("creates a draft at version 1 owned by the grant, with one audit row and no values in it", async () => {
    const row = await created();
    expect(row).toMatchObject({
      status: "draft",
      version: 1,
      createdBy: "r1",
      contactConsent: true,
      publishContact: true,
      contactPhone: "(00) 0000-0001",
    });
    const [only, ...rest] = await audit(row.id);
    expect(rest).toEqual([]);
    expect(only).toMatchObject({
      entity_type: "local_service",
      action: "create",
      editor: "r1",
      actor_role: "editor",
      source: "redacted",
    });
    const text = JSON.stringify(only);
    expect(text).not.toMatch(/NEW-SERVICE-NAME|0000-0001|moto-novo/);
  });

  it("refuses a published contact without consent, writing nothing", async () => {
    const result = await repoA.localServices.create(
      input({ contactConsent: false, publishContact: true }),
      EDITOR,
    );
    expect(result).toEqual({ ok: false, reason: "consent_required" });
    expect(await repoA.localServices.all()).toMatchObject({
      rows: [{ id: abIds("a").service }],
    });
  });

  it("refuses another destination's place and a taken slug", async () => {
    expect(
      await repoA.localServices.create(
        input({ placeId: abIds("b").place }),
        EDITOR,
      ),
    ).toEqual({ ok: false, reason: "unknown_place" });
    expect(
      await repoA.localServices.create(input({ slug: "boatman" }), EDITOR),
    ).toEqual({ ok: false, reason: "slug_taken" });
  });

  it("refuses unknown fields and rolls back when the audit row is swallowed", async () => {
    await expect(
      repoA.localServices.create(
        { ...input(), status: "published" } as never,
        EDITOR,
      ),
    ).rejects.toThrow(/unknown input field/);
    await d1.prepare(SILENCE).run();
    await expect(repoA.localServices.create(input(), EDITOR)).rejects.toThrow();
    expect(
      await rows("SELECT id FROM local_services WHERE slug = 'moto-novo'"),
    ).toEqual([]);
  });
});

describe("localServices.update", () => {
  it("records a consent decision as changed column names, never values", async () => {
    const row = await created({ contactConsent: false, publishContact: false });
    const result = await repoA.localServices.update(
      row.id,
      1,
      { contactConsent: true, publishContact: true },
      OTHER,
    );
    expect(result).toMatchObject({
      ok: true,
      row: { version: 2, contactConsent: true, publishContact: true },
      changed: ["contact_consent", "publish_contact"],
    });
    const last = (await audit(row.id)).at(-1);
    expect(last).toMatchObject({ action: "update", editor: "r9" });
    expect(JSON.parse(String(last?.after_summary))).toEqual({
      version: 2,
      changed: ["contact_consent", "publish_contact"],
    });
  });

  it("stops publishing the contact when consent is withdrawn", async () => {
    const row = await created();
    const result = await repoA.localServices.update(
      row.id,
      1,
      { contactConsent: false },
      EDITOR,
    );
    expect(result).toMatchObject({
      ok: true,
      row: { contactConsent: false, publishContact: false },
      changed: ["contact_consent", "publish_contact"],
    });
    expect(
      await repoA.localServices.update(
        row.id,
        2,
        { publishContact: true },
        EDITOR,
      ),
    ).toEqual({ ok: false, reason: "consent_required" });
    expect(
      await repoA.localServices.update(
        row.id,
        2,
        { contactConsent: false, publishContact: true },
        EDITOR,
      ),
    ).toEqual({ ok: false, reason: "consent_required" });
  });

  it("is stale at another version, a no-op when nothing changes, and not_found across destinations", async () => {
    const row = await created();
    expect(
      await repoA.localServices.update(row.id, 2, { license: "x" }, EDITOR),
    ).toEqual({ ok: false, reason: "stale" });
    const same = await repoA.localServices.update(
      row.id,
      1,
      { license: "CC-BY-4.0" },
      EDITOR,
    );
    expect(same).toMatchObject({ ok: true, row: { version: 1 }, changed: [] });
    expect(await audit(row.id)).toHaveLength(1);
    expect(
      await repoB.localServices.update(row.id, 1, { license: "x" }, EDITOR),
    ).toEqual({ ok: false, reason: "not_found" });
  });

  it("keeps a published service servable: no machine-translated default-locale entry", async () => {
    const row = await created();
    const published = await repoA.localServices.publish(row.id, 1, EDITOR);
    expect(published).toMatchObject({ ok: true, row: { status: "published" } });
    expect(
      await repoA.localServices.update(
        row.id,
        2,
        { content: { en: entry("MT", true) } },
        EDITOR,
      ),
    ).toEqual({ ok: false, reason: "ineligible" });
  });
});

describe("Codex review on #172", () => {
  it("lets a consent withdrawal through on a published service that is no longer servable", async () => {
    const row = await created();
    await repoA.localServices.publish(row.id, 1, EDITOR);
    // A published row that fails today's eligibility (only a machine-
    // translated default-locale entry), as an older rule could have left it.
    await rows(
      "UPDATE local_services SET content = ? WHERE id = ?",
      JSON.stringify({ en: entry("MT", true) }),
      row.id,
    );
    d1.resetInvocation();
    expect(
      await repoA.localServices.update(
        row.id,
        2,
        { contactConsent: false },
        EDITOR,
      ),
    ).toMatchObject({
      ok: true,
      row: { contactConsent: false, publishContact: false, version: 3 },
    });
    expect(
      await repoA.localServices.update(
        row.id,
        3,
        { contactPhone: null },
        EDITOR,
      ),
    ).toMatchObject({ ok: true, row: { contactPhone: null, version: 4 } });
    // Any other edit of that row is still held to eligibility.
    expect(
      await repoA.localServices.update(row.id, 4, { license: "x" }, EDITOR),
    ).toEqual({ ok: false, reason: "ineligible" });
  });

  it("refuses to publish a service that is not servable, writing nothing", async () => {
    const mt = await created({ content: { en: entry("MT", true) } });
    expect(await repoA.localServices.publish(mt.id, 1, EDITOR)).toEqual({
      ok: false,
      reason: "ineligible",
    });
    const noDefault = await created({
      slug: "so-pt",
      content: { "pt-BR": entry("PT ONLY") },
    });
    expect(await repoA.localServices.publish(noDefault.id, 1, ADMIN)).toEqual({
      ok: false,
      reason: "ineligible",
    });
    const future = await created({
      slug: "futuro",
      checkedAt: new Date(AB_NOW + 86_400_000),
    });
    expect(await repoA.localServices.publish(future.id, 1, EDITOR)).toEqual({
      ok: false,
      reason: "ineligible",
    });
    for (const id of [mt.id, noDefault.id, future.id]) {
      expect(await repoA.localServices.stored(id)).toMatchObject({
        status: "draft",
        version: 1,
      });
      expect((await audit(id)).map((a) => a.action)).toEqual(["create"]);
    }
  });
});

describe("Codex review on #172, second round", () => {
  it("refuses a visible contact the public contract would reject, writing nothing", async () => {
    // A contact visitors would see must parse as the public ServiceContact,
    // or the directory drops the whole service.
    expect(
      await repoA.localServices.create(
        input({ slug: "fone-ruim", contactPhone: "123" }),
        EDITOR,
      ),
    ).toEqual({ ok: false, reason: "invalid_contact" });
    expect(
      await repoA.localServices.create(
        input({ slug: "mail-ruim", contactEmail: "not-an-email" }),
        EDITOR,
      ),
    ).toEqual({ ok: false, reason: "invalid_contact" });
    const row = await created();
    expect(
      await repoA.localServices.update(
        row.id,
        1,
        { contactEmail: "not-an-email" },
        EDITOR,
      ),
    ).toEqual({ ok: false, reason: "invalid_contact" });
    expect((await audit(row.id)).map((a) => a.action)).toEqual(["create"]);
    // A contact nobody sees is the editor's record, valid or not.
    expect(
      await repoA.localServices.update(
        row.id,
        1,
        { publishContact: false, contactPhone: "123" },
        EDITOR,
      ),
    ).toMatchObject({ ok: true, row: { contactPhone: "123", version: 2 } });
    // Publishing it again needs a valid number first.
    expect(
      await repoA.localServices.update(
        row.id,
        2,
        { publishContact: true },
        EDITOR,
      ),
    ).toEqual({ ok: false, reason: "invalid_contact" });
  });

  it("takes only a public slug and source URL", async () => {
    // Codex review on #172, third round: the public contract's slugSchema
    // drops any other slug from the directory.
    for (const slug of ["Moto Taxi", "moto_taxi", "-moto", "a".repeat(101)]) {
      await expect(
        repoA.localServices.create(input({ slug }), EDITOR),
        slug,
      ).rejects.toThrow(RangeError);
    }
    const row = await created({ slug: "a".repeat(100) });
    await expect(
      repoA.localServices.update(row.id, 1, { slug: "Moto Taxi" }, EDITOR),
    ).rejects.toThrow(RangeError);
    // The same for a source URL the public contract's z.url() rejects.
    await expect(
      repoA.localServices.create(
        input({ slug: "url-ruim", sourceUrl: "http://exa mple.com" }),
        EDITOR,
      ),
    ).rejects.toThrow(RangeError);
    expect((await audit(row.id)).map((a) => a.action)).toEqual(["create"]);
  });

  it("still lets an invalid legacy contact be taken down, and refuses to publish it", async () => {
    const row = await created();
    await rows(
      "UPDATE local_services SET contact_phone = 'call me' WHERE id = ?",
      row.id,
    );
    d1.resetInvocation();
    expect(await repoA.localServices.publish(row.id, 1, EDITOR)).toEqual({
      ok: false,
      reason: "invalid_contact",
    });
    expect(
      await repoA.localServices.update(
        row.id,
        1,
        { contactPhone: null },
        EDITOR,
      ),
    ).toMatchObject({ ok: true, row: { contactPhone: null, version: 2 } });
  });
});

describe("localServices.publish and unpublish", () => {
  it("lets only the creator or an admin change the state", async () => {
    const row = await created();
    expect(await repoA.localServices.publish(row.id, 1, OTHER)).toEqual({
      ok: false,
      reason: "not_owner",
    });
    expect(await repoA.localServices.publish(row.id, 1, EDITOR)).toMatchObject({
      ok: true,
      row: { status: "published", version: 2 },
    });
    expect(await repoA.localServices.unpublish(row.id, 2, ADMIN)).toMatchObject(
      { ok: true, row: { status: "draft", version: 3 } },
    );
    expect((await audit(row.id)).map((a) => a.action)).toEqual([
      "create",
      "publish",
      "unpublish",
    ]);
  });

  it("publishes the contact to visitors only with consent and the editor's choice", async () => {
    const row = await created();
    await repoA.localServices.publish(row.id, 1, EDITOR);
    expect(await repoA.localServices.byId(row.id)).toMatchObject({
      contactPhone: "(00) 0000-0001",
    });
    await repoA.localServices.update(
      row.id,
      2,
      { publishContact: false },
      EDITOR,
    );
    expect(await repoA.localServices.byId(row.id)).toMatchObject({
      contactPhone: null,
    });
    // The editor still sees the stored number.
    expect(await repoA.localServices.stored(row.id)).toMatchObject({
      contactPhone: "(00) 0000-0001",
    });
  });
});

describe("localServices.all", () => {
  it("pages every service of the destination in id order, drafts included", async () => {
    await created({ slug: "s-1" });
    await created({ slug: "s-2" });
    const first = await repoA.localServices.all({ limit: 2 });
    expect(first.rows).toHaveLength(2);
    expect(first.more).toBe(true);
    const next = await repoA.localServices.all({
      limit: 2,
      after: first.rows.at(-1)?.id,
    });
    expect(next.more).toBe(false);
    const ids = [...first.rows, ...next.rows].map((r) => r.id);
    expect(ids).toEqual([...ids].sort());
    expect(ids).toHaveLength(3);
    expect(JSON.stringify(await repoB.localServices.all())).not.toContain(
      "moto",
    );
  });
});
