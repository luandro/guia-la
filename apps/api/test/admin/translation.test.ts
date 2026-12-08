// 07-6b: translation review through PATCH. An editor who edits a translation
// without saying they reviewed it leaves the machine-translated flag alone;
// naming it in `reviewed` clears that locale only. The default locale's edit
// never touches the others.
import { seedRows } from "@guia-la/db/test-support";
import { describe, expect, it } from "vitest";

import { EDITORS, world } from "../seed.test-helper";
import type { World } from "../seed.test-helper";
import {
  adminGet,
  adminPatch,
  auditRows,
  entry,
  sortedUuid,
} from "./places.test-helper";

/** One draft of A with the two locales; pt-BR is flagged machine translated. */
async function seedTranslated(w: World): Promise<string> {
  const id = sortedUuid(91);
  await seedRows(w.stand, w.a, "places", [
    {
      id,
      slug: "traduzido",
      categoryId: "beach",
      lat: 0,
      lng: 0,
      content: {
        en: entry("SEED-A BASE"),
        "pt-BR": { ...entry("SEED-A MT"), machineTranslated: true },
      },
      source: "seed-A",
      sourceUrl: "https://example.invalid/a",
      checkedAt: new Date("2026-11-01T00:00:00.000Z"),
      license: "CC-BY-4.0",
      status: "draft",
    },
  ]);
  return id;
}

const flags = async (w: World, id: string) => {
  const res = await adminGet(w, "cotijuba", id, EDITORS.a);
  const { data } = (await res.json()) as {
    data: { content: Record<string, { machineTranslated: boolean }> };
  };
  return Object.fromEntries(
    Object.entries(data.content).map(([locale, e]) => [
      locale,
      e.machineTranslated,
    ]),
  );
};

describe("translation review", () => {
  it("keeps the flag when the edit does not claim a review", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      content: { "pt-BR": { ...entry("EDITED"), machineTranslated: true } },
    });
    expect(res.status).toBe(200);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": true });
  });

  it("clears the flag of a reviewed locale, and the audit names only the locale", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      reviewed: ["pt-BR"],
    });
    expect(res.status).toBe(200);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": false });
    expect((await auditRows(w)).at(-1)).toMatchObject({
      after_summary:
        '{"version":2,"changed":["content"],"locales":["pt-BR"],"reviewed":["pt-BR"]}',
    });
  });

  it("an edit of one locale and a review of another records both flags and locale codes", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      content: { en: entry("NEW BASE") },
      reviewed: ["pt-BR"],
    });
    expect(res.status).toBe(200);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": false });
    expect((await auditRows(w)).at(-1)).toMatchObject({
      after_summary:
        '{"version":2,"changed":["content"],"locales":["en","pt-BR"],"reviewed":["pt-BR"]}',
    });
  });

  it("reviewed names a locale neither stored nor sent: 400 and nothing written", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      reviewed: ["es"],
    });
    expect(res.status).toBe(400);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": true });
    expect(await auditRows(w)).toHaveLength(0);
  });

  it("a stale version is 409 before the reviewed-locale check", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const bumped = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      lat: 1,
    });
    expect(bumped.status).toBe(200);
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      reviewed: ["es"],
    });
    expect(res.status).toBe(409);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": true });
    expect(await auditRows(w)).toHaveLength(1);
  });

  it("a locale sent machine translated and reviewed at once is 400", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      content: { "pt-BR": { ...entry("X"), machineTranslated: true } },
      reviewed: ["pt-BR"],
    });
    expect(res.status).toBe(400);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": true });
    expect(await auditRows(w)).toHaveLength(0);
  });

  it("editing the default locale leaves the translations flagged", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, {
      version: 1,
      content: { en: entry("NEW BASE") },
    });
    expect(res.status).toBe(200);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": true });
  });

  it("a duplicate reviewed locale is 400 and writes nothing", async () => {
    const w = await world();
    const id = await seedTranslated(w);
    const body = {
      version: 1,
      content: { en: entry("X") },
      reviewed: ["en", "en"],
    };
    const res = await adminPatch(w, "cotijuba", id, EDITORS.a, body);
    expect(res.status, JSON.stringify(body)).toBe(400);
    expect(await flags(w, id)).toEqual({ en: false, "pt-BR": true });
    expect(await auditRows(w)).toHaveLength(0);
  });
});
