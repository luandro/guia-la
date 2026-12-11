import { describe, expect, it } from "vitest";

import { createTestD1 } from "./d1";

// Review round 3 for unit 07-0a.

async function tenants() {
  const d1 = createTestD1();
  await d1.exec(
    "CREATE TABLE places (id INTEGER PRIMARY KEY, destination_id TEXT NOT NULL, name TEXT)",
  );
  await d1.batch([
    d1
      .prepare("INSERT INTO places (destination_id, name) VALUES (?, ?)")
      .bind("A", "a1"),
    d1
      .prepare("INSERT INTO places (destination_id, name) VALUES (?, ?)")
      .bind("B", "b1"),
  ]);
  return d1;
}
const SCOPED =
  "SELECT name FROM places WHERE (?1 IS NULL OR destination_id = ?1)";

describe("non-finite numbers are rejected at bind", () => {
  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    "rejects %s instead of binding NULL (tenant predicate must not fail open)",
    async (value) => {
      const d1 = await tenants();
      await expect(d1.prepare(SCOPED).bind(value).all()).rejects.toThrow(
        /finite/i,
      );
      await expect(d1.batch([d1.prepare(SCOPED).bind(value)])).rejects.toThrow(
        /finite/i,
      );
    },
  );

  it("still scopes each tenant correctly with real values", async () => {
    const d1 = await tenants();
    expect((await d1.prepare(SCOPED).bind("A").all()).results).toEqual([
      { name: "a1" },
    ]);
    expect((await d1.prepare(SCOPED).bind("B").all()).results).toEqual([
      { name: "b1" },
    ]);
    expect((await d1.prepare(SCOPED).bind(null).all()).results).toHaveLength(2);
  });
});

describe("every named parameter form is rejected", () => {
  it.each([
    "INSERT INTO places VALUES (:1, 'x', 'y')",
    "INSERT INTO places VALUES (@2, 'x', 'y')",
    "INSERT INTO places VALUES ($3x, 'x', 'y')",
    "INSERT INTO places VALUES (:id, 'x', 'y')",
    "INSERT INTO places VALUES (@id, 'x', 'y')",
    "INSERT INTO places VALUES ($id, 'x', 'y')",
  ])("rejects %j in exec, prepare and batch, writing nothing", async (text) => {
    const d1 = await tenants();
    await expect(d1.exec(text)).rejects.toThrow(/named parameters/i);
    await expect(d1.prepare(text).run()).rejects.toThrow(/named parameters/i);
    await expect(d1.batch([d1.prepare(text).bind(1)])).rejects.toThrow(
      /named parameters/i,
    );
    const n = await d1.prepare("SELECT COUNT(*) AS n FROM places").first("n");
    expect(n).toBe(2);
  });

  it("does not reject the characters inside text or quoted identifiers", async () => {
    const d1 = createTestD1();
    await expect(
      d1.prepare("SELECT ':1 @2 $3x' AS \"$a\", 1 AS b$c").all(),
    ).resolves.toBeDefined();
  });
});
