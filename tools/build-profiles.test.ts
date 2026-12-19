import { describe, expect, it } from "vitest";

import cotijubaDestination from "../destinations/cotijuba/destination.js";
import serraDestination from "../destinations/serra/destination.js";
import cotijubaWeb from "../profiles/cotijuba-web.js";
import flagship from "../profiles/flagship.js";
import serraWeb from "../profiles/serra-web.js";

// Phase 06 requirement 4: the web profiles carry exactly their destination's
// widgets, and the flagship profile is the deduplicated union of both.
describe("authored build profiles", () => {
  it("gives each web profile exactly its destination's widgets", () => {
    expect(cotijubaWeb.widgets).toEqual([...cotijubaDestination.widgets]);
    expect(serraWeb.widgets).toEqual([...serraDestination.widgets]);
  });

  it("derives the flagship union from both destinations without duplicates", () => {
    expect([...flagship.widgets].sort()).toEqual([
      "guides",
      "local-services",
      "places",
      "tides",
      "trails",
      "transport",
    ]);
    expect(new Set(flagship.widgets).size).toBe(flagship.widgets.length);
  });
});
