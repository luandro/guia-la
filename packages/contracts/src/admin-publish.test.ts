// Contracts of the publish state writes (07-6b). Looked up by name, so a
// missing schema fails an assertion instead of breaking the import.
import { describe, expect, it } from "vitest";
import type { z } from "zod";

import * as contracts from "./index";

type Schema = z.ZodType;
const byName = (name: string): Schema => {
  const found = (contracts as unknown as Record<string, unknown>)[name];
  expect(found, `contracts.${name}`).toBeDefined();
  return found as Schema;
};
const accepts = (schema: Schema, value: unknown) =>
  schema.safeParse(value).success;

describe("publish state body", () => {
  it("carries the version and nothing else", () => {
    const body = byName("adminPlaceVersionBodySchema");
    expect(accepts(body, { version: 1 })).toBe(true);
    for (const [name, value] of [
      ["zero", { version: 0 }],
      ["text", { version: "1" }],
      ["missing", {}],
      ["a status", { version: 1, status: "published" }],
      ["a destination", { version: 1, destination_id: "d-b" }],
    ] as const) {
      expect(accepts(body, value), name).toBe(false);
    }
  });
});
