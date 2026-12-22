import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { abIds, seedAB } from "./ab-fixture.test-helper";
import { applyMigrations } from "./migrate";
import { forDestination } from "./repository";
import type { Repository } from "./repository";

// 08-5 (Codex review on #159): the services list needs the category of many
// linked places. places.byIds reads them in one statement, so a page of
// services costs one place query, not one per row.

let d1: ReturnType<typeof createTestD1>;
let repo: Repository;
beforeEach(async () => {
  d1 = createTestD1();
  await applyMigrations(d1);
  const ab = await seedAB(d1);
  repo = forDestination(d1, ab.a);
});

describe("places.byIds", () => {
  it("returns this destination's rows for the ids, in one query", async () => {
    const prepare = vi.spyOn(d1, "prepare");
    const rows = await repo.places.byIds([
      abIds("a").place,
      abIds("a").place,
      abIds("b").place,
      "missing",
    ]);
    expect(rows.map((p) => p.id)).toEqual([abIds("a").place]);
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it("answers an empty list without a query and caps the id count", async () => {
    const prepare = vi.spyOn(d1, "prepare");
    expect(await repo.places.byIds([])).toEqual([]);
    expect(prepare).not.toHaveBeenCalled();
    const ids = Array.from({ length: 51 }, (_, n) => "p-" + n);
    await expect(repo.places.byIds(ids)).rejects.toThrow(RangeError);
    await expect(repo.places.byIds([""])).rejects.toThrow(/invalid/);
  });
});
