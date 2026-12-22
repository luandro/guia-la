import { destinations } from "@guia-la/core";
import { describe, expect, it } from "vitest";

import {
  destinationId as cotijubaId,
  loadDestination as loadCotijuba,
} from "./profiles/cotijuba.js";
import {
  destinationId as serraId,
  loadDestination as loadSerra,
} from "./profiles/serra.js";

describe("per-profile fixture imports", () => {
  it("loads Cotijuba from the Cotijuba profile only", () => {
    expect(cotijubaId).toBe(destinations.cotijuba.id);
    expect(loadCotijuba("cotijuba").ok).toBe(true);
    const excluded = loadCotijuba("serra");
    expect(excluded.ok).toBe(false);
    if (!excluded.ok) {
      expect(excluded.error.message).toMatch(/serra/);
    }
  });

  it("loads Serra from the Serra profile only", () => {
    expect(serraId).toBe(destinations.serra.id);
    expect(loadSerra("serra").ok).toBe(true);
    const excluded = loadSerra("cotijuba");
    expect(excluded.ok).toBe(false);
    if (!excluded.ok) {
      expect(excluded.error.message).toMatch(/cotijuba/);
    }
  });
});
