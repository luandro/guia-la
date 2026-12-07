import { describe, expect, it } from "vitest";

import { createTestD1 } from "./d1";

// Senior review of round 4 for unit 07-0a.

describe("$ inside unquoted non-ASCII identifiers", () => {
  it.each(["é$é", "a$é", "éa$1", "é$"])("accepts alias %s", async (name) => {
    const d1 = createTestD1();
    await expect(d1.prepare(`SELECT 1 AS ${name}`).first(name)).resolves.toBe(
      1,
    );
  });
});
