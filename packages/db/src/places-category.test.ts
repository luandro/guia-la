import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it } from "vitest";

import { abIds, seedAB } from "./ab-fixture.test-helper";
import { applyMigrations } from "./migrate";
import { forDestination } from "./repository";
import type { Repository } from "./repository";

let repo: Repository;
beforeEach(async () => {
  const d1 = createTestD1();
  await applyMigrations(d1);
  const ab = await seedAB(d1);
  repo = forDestination(d1, ab.a);
});

describe("places.list categoryId filter", () => {
  it("returns only the places of that category, inside the destination", async () => {
    const own = await repo.places.list({ categoryId: abIds("a").category });
    expect(own.map((p) => p.id)).toEqual([abIds("a").place]);
    // "shared" is a category id of both destinations; no place uses it.
    expect(await repo.places.list({ categoryId: "shared" })).toEqual([]);
    // B's category id never matches an A place.
    expect(await repo.places.list({ categoryId: abIds("b").category })).toEqual(
      [],
    );
  });

  it("composes with status and limit, and rejects a malformed id", async () => {
    expect(
      await repo.places.list({
        categoryId: abIds("a").category,
        status: "draft",
      }),
    ).toEqual([]);
    expect(
      (await repo.places.list({ categoryId: abIds("a").category, limit: 1 }))
        .length,
    ).toBe(1);
    await expect(repo.places.list({ categoryId: "" })).rejects.toThrow(
      /invalid/,
    );
  });
});
