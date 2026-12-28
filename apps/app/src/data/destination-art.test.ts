import { describe, expect, it, vi } from "vitest";

import { CATEGORY_IDS } from "@guia-la/core";

import { DRAWN_MAPS, KIND_DRAWINGS, spotOn } from "./destination-art";
import { MAP_AREAS } from "./map-area";

vi.mock("expo-image", () => ({}));

/**
 * Failure class served: a pin of the drawn map that points at the wrong shore.
 * The drawing is a crop of the real outline, so known positions must land
 * where the drawing has them.
 */
const map = DRAWN_MAPS.cotijuba!;

describe("Cotijuba's drawn map", () => {
  it("puts the pier and the lighthouse where the drawing has them", () => {
    // The drawing is 390 by 534 units.
    const pier = spotOn(map, map.pier!)!;
    expect(pier.x * 390).toBeCloseTo(104, 0);
    expect(pier.y * 534).toBeCloseTo(489, 0);
    const light = spotOn(map, { lat: -1.268, lng: -48.5625 })!;
    expect(light.x * 390).toBeCloseTo(49, 0);
    expect(light.y * 534).toBeCloseTo(463, 0);
  });

  it("has no spot for a place outside the drawing", () => {
    expect(spotOn(map, { lat: -1.3, lng: -48.48 })).toBeNull();
  });

  it("lies inside the area of the street map, in its true proportions", () => {
    const { west, east, north, south } = MAP_AREAS.cotijuba.bounds;
    expect(map.lng[0]).toBeGreaterThan(west);
    expect(map.lng[1]).toBeLessThan(east);
    expect(map.lat[0]).toBeLessThan(north);
    expect(map.lat[1]).toBeGreaterThan(south);
    const width = map.lng[1] - map.lng[0];
    const height = map.lat[0] - map.lat[1];
    expect(width / height).toBeCloseTo(map.ratio, 2);
  });
});

describe("Kind drawings", () => {
  it("gives every kind a drawing, and distinct drawings to culture, attraction and service", () => {
    for (const id of CATEGORY_IDS) {
      expect(KIND_DRAWINGS[id], id).toBeDefined();
    }
    const existing = [
      KIND_DRAWINGS.beach,
      KIND_DRAWINGS.restaurant,
      KIND_DRAWINGS.stay,
      KIND_DRAWINGS.trail,
    ];
    const newDrawings = [
      KIND_DRAWINGS.culture,
      KIND_DRAWINGS.attraction,
      KIND_DRAWINGS.service,
    ];
    expect(new Set(newDrawings).size).toBe(3);
    for (const drawing of newDrawings) {
      expect(existing).not.toContain(drawing);
    }
  });
});
