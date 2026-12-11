// 07-6a round 2: the admin draft list reads one keyset page at a time, in id
// order, so a row is never skipped or repeated when rows are inserted.
import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it } from "vitest";

import { abIds, AB_NOW, seedAB } from "./ab-fixture.test-helper";
import type { DestinationId } from "./destination-id";
import { resolveDestination } from "./destination-id";
import { applyMigrations } from "./migrate";
import { forDestination } from "./repository";
import type { Repository } from "./repository";
import { seedRows } from "./test-support";

let d1: ReturnType<typeof createTestD1>;
let a: DestinationId;
let b: DestinationId;
let repoA: Repository;
let repoB: Repository;

beforeEach(async () => {
  d1 = createTestD1();
  await applyMigrations(d1);
  const ab = await seedAB(d1);
  a = ab.a;
  b = ab.b;
  repoA = forDestination(d1, ab.a);
  repoB = forDestination(d1, ab.b);
});

const entry = (name: string) => ({
  name,
  summary: name + " summary",
  machineTranslated: false,
});
/** One place named by its id, tagged with its destination so a leak shows. */
const place = (
  id: string,
  tag: "a" | "b" = "a",
  status: "draft" | "published" = "draft",
) => ({
  id,
  slug: id,
  categoryId: "beach-" + tag,
  lat: 0,
  lng: 0,
  content: { en: entry("seed-" + tag + " " + id) },
  source: "seed-" + tag,
  sourceUrl: "https://example.invalid/s",
  checkedAt: new Date(AB_NOW),
  license: "CC-BY-4.0",
  status,
});
const seedA = (...rows: ReturnType<typeof place>[]) =>
  seedRows(d1, a, "places", rows);

/** One page as places.drafts answers it: the rows, and whether more follow. */
interface Page {
  rows: { id: string; source: string }[];
  more: boolean;
}
/**
 * places.drafts, looked up by name: until the method exists this fails an
 * assertion instead of the compile.
 */
function drafts(repo: Repository) {
  const found = (repo.places as unknown as Record<string, unknown>).drafts;
  expect(found, "places.drafts").toBeTypeOf("function");
  return found as (page?: { limit?: number; after?: string }) => Promise<Page>;
}
const idsOf = (page: Page) => page.rows.map((row) => row.id);

describe("places.drafts", () => {
  it("answers the destination's drafts in id order, whatever order they were written in, and no published or foreign row", async () => {
    await seedA(
      place("d3"),
      place("d1"),
      place("d2"),
      place("pub", "a", "published"),
    );
    await seedRows(d1, b, "places", [place("e1", "b"), place("f1", "b")]);

    const first = await drafts(repoA)({ limit: 2 });
    expect(idsOf(first)).toEqual(["d1", "d2"]);
    expect(first.more).toBe(true);
    expect(first.rows[1]).toMatchObject({
      source: "seed-a",
      destinationId: abIds("a").destination,
    });

    const last = await drafts(repoA)({ limit: 2, after: "d2" });
    expect(idsOf(last)).toEqual(["d3"]);
    expect(last.more).toBe(false);

    // Serra's drafts answer for Serra only.
    const serra = await drafts(repoB)();
    expect(idsOf(serra)).toEqual(["e1", "f1"]);
    expect(JSON.stringify(serra)).not.toContain("seed-a");
    // A Serra id as a cursor position names no row of Cotijuba's.
    expect(await drafts(repoA)({ after: "f1" })).toEqual({
      rows: [],
      more: false,
    });
  });

  it("never skips or repeats a row: one written between two pages is read once if it sorts after the cursor", async () => {
    await seedA(place("d1"), place("d2"), place("d5"));
    const first = await drafts(repoA)({ limit: 2 });
    expect(idsOf(first)).toEqual(["d1", "d2"]);
    await seedA(place("d0"), place("d3"));
    const second = await drafts(repoA)({ limit: 2, after: "d2" });
    expect(idsOf(second)).toEqual(["d3", "d5"]);
    expect(second.more).toBe(false);
  });

  it("holds fifty rows by default and a hundred at most, and reads past a page to say whether more follow", async () => {
    await seedA(
      ...Array.from({ length: 101 }, (_, n) =>
        place("f" + String(n).padStart(3, "0")),
      ),
    );
    const page = await drafts(repoA)();
    expect(page.rows).toHaveLength(50);
    expect(idsOf(page).at(-1)).toBe("f049");
    expect(page.more).toBe(true);

    // A hundred is the most one page holds.
    const most = await drafts(repoA)({ limit: 100 });
    expect(most.rows).toHaveLength(100);
    expect(most.more).toBe(true);

    // Exactly one page left, and it is full: nothing follows it.
    const exact = await drafts(repoA)({ limit: 51, after: "f049" });
    expect(exact.rows).toHaveLength(51);
    expect(idsOf(exact).at(-1)).toBe("f100");
    expect(exact.more).toBe(false);
  });

  it("refuses a malformed limit or cursor before any query", async () => {
    let prepared = 0;
    const spy = {
      prepare: (sql: string) => {
        prepared += 1;
        return d1.prepare(sql);
      },
      batch: (statements: never[]) => d1.batch(statements),
    } as never;
    // Handles are bound to the issuing db, so the handle is issued through the spy.
    const repo = forDestination(
      spy,
      (await resolveDestination(spy, "cotijuba"))!,
    );
    prepared = 0;
    for (const bad of [
      { limit: 0 },
      { limit: 101 },
      { limit: NaN },
      { limit: 1.5 },
      { after: "" },
      { after: "x".repeat(201) },
    ]) {
      await expect(drafts(repo)(bad)).rejects.toThrow(RangeError);
      expect(prepared, JSON.stringify(bad)).toBe(0);
    }
  });
});
