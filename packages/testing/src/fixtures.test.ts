import { describe, expect, it } from "vitest";

import { loadFixture } from "./fixtures";

describe("loadFixture", () => {
  it("returns the validated destination record", () => {
    const destination = loadFixture("cotijuba", "destination");
    expect(destination.id).toBe("cotijuba");
    expect(destination.defaultLocale).toBe("pt-BR");
    expect(destination.source).toBe("synthetic");
  });

  it("returns the validated category and place arrays", () => {
    expect(loadFixture("cotijuba", "categories")).toHaveLength(7);
    expect(loadFixture("cotijuba", "places")).toHaveLength(10);
    expect(loadFixture("serra", "places")).toHaveLength(5);
  });

  it("fails loudly on an unknown destination instead of an empty set", () => {
    expect(() => loadFixture("fernando", "places")).toThrow(
      /unknown destination "fernando"/,
    );
  });

  it("fails loudly on an unknown kind, even through a cast", () => {
    expect(() =>
      loadFixture("cotijuba", "boats" as unknown as "places"),
    ).toThrow(/unknown fixture kind "boats"/);
  });
});
