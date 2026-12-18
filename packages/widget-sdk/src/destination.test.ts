import { describe, expect, it } from "vitest";

import { defineDestination, validateDestination } from "./index.js";

describe("destination validation", () => {
  it("accepts known widget ids from a plain registry", () => {
    expect(() =>
      validateDestination(
        { id: "cotijuba", widgets: ["places"] },
        { places: {} },
      ),
    ).not.toThrow();
  });

  it("rejects an unknown widget id and names it", () => {
    expect(() =>
      validateDestination(
        { id: "cotijuba", widgets: ["missing-widget"] },
        { places: {} },
      ),
    ).toThrow(/missing-widget/);
  });

  it("defines a destination", () => {
    expect(defineDestination({ id: "cotijuba", widgets: ["places"] }).id).toBe(
      "cotijuba",
    );
  });
});
