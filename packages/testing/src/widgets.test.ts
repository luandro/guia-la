import { describe, expect, it } from "vitest";

import cotijuba from "../../../destinations/cotijuba/destination";
import serra from "../../../destinations/serra/destination";

import { flagshipRegistry } from "./widgets";

/**
 * Failure class: a widget is added to a destination and this copy of the
 * flagship registry stays behind, so tests that read it miss the new widget.
 */
describe("flagshipRegistry", () => {
  it("holds every destination's widgets, in the composed order", () => {
    const ids = [...new Set([...cotijuba.widgets, ...serra.widgets])].sort();
    expect(Object.keys(flagshipRegistry)).toEqual(ids);
  });

  it("keeps each widget under its own id", () => {
    for (const [id, widget] of Object.entries(flagshipRegistry)) {
      expect(widget.manifest.id).toBe(id);
    }
  });
});
