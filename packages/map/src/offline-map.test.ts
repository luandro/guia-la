import { describe, expect, it } from "vitest";

import {
  OFFLINE_LIMITS,
  planOfflineMap,
  tileJsonUrls,
  tilesIn,
  type MapStyle,
} from "./offline-map";

const island = { west: -48.62, south: -1.31, east: -48.47, north: -1.19 };

const style: MapStyle = {
  sprite: "https://tiles.example.org/sprites/liberty",
  glyphs: "https://tiles.example.org/fonts/{fontstack}/{range}.pbf",
  sources: {
    openmaptiles: { url: "https://tiles.example.org/planet" },
    relief: {
      tiles: ["https://tiles.example.org/relief/{z}/{x}/{y}.png"],
      maxzoom: 6,
    },
  },
  layers: [
    { layout: { "text-font": ["Noto Sans Regular"] } },
    {
      layout: {
        "text-font": [
          "case",
          ["==", ["get", "capital"], 2],
          ["literal", ["Noto Sans Bold"]],
          ["literal", ["Noto Sans Regular"]],
        ],
      },
    },
    {},
  ],
};
const planet = {
  "https://tiles.example.org/planet": {
    tiles: ["https://tiles.example.org/planet/v1/{z}/{x}/{y}.pbf"],
    minzoom: 0,
    maxzoom: 14,
  },
};

describe("tilesIn", () => {
  it("covers the world with one tile at zoom 0", () => {
    expect(tilesIn(island, 0, 0)).toEqual([{ z: 0, x: 0, y: 0 }]);
  });

  it("finds the tile that holds a known point", () => {
    // Cotijuba, zoom 14: x = floor((180 - 48.55) / 360 * 2^14) = 5982.
    const point = { west: -48.55, south: -1.25, east: -48.55, north: -1.25 };
    expect(tilesIn(point, 14, 14)).toEqual([{ z: 14, x: 5982, y: 8248 }]);
  });

  it("goes from north to south and stays inside the grid", () => {
    const world = { west: -180, south: -90, east: 180, north: 90 };
    expect(tilesIn(world, 1, 1)).toEqual([
      { z: 1, x: 0, y: 0 },
      { z: 1, x: 0, y: 1 },
      { z: 1, x: 1, y: 0 },
      { z: 1, x: 1, y: 1 },
    ]);
  });
});

describe("planOfflineMap", () => {
  it("names the tile lists to fetch first", () => {
    expect(tileJsonUrls(style)).toEqual(["https://tiles.example.org/planet"]);
  });

  it("stays far inside the provider's limit for the island", () => {
    const { tiles } = planOfflineMap(style, planet, island, 14);
    expect(tiles.length).toBeGreaterThan(30);
    expect(tiles.length).toBeLessThan(200);
    expect(tiles).toContain(
      "https://tiles.example.org/planet/v1/14/5982/8248.pbf",
    );
    expect(new Set(tiles).size).toBe(tiles.length);
  });

  it("does not ask a source for zooms it does not have", () => {
    const { tiles } = planOfflineMap(style, planet, island, 14);
    const relief = tiles.filter((url) => url.includes("/relief/"));
    expect(relief.length).toBeGreaterThan(0);
    expect(relief.every((url) => Number(url.split("/").at(-3)) <= 6)).toBe(
      true,
    );
  });

  it("saves the fonts and icons the style uses", () => {
    const { assets } = planOfflineMap(style, planet, island, 14);
    expect(assets).toContain("https://tiles.example.org/planet");
    expect(assets).toContain(
      "https://tiles.example.org/sprites/liberty@2x.png",
    );
    expect(assets.filter((url) => url.includes("/fonts/"))).toHaveLength(6);
    expect(assets).toContain(
      "https://tiles.example.org/fonts/Noto%20Sans%20Bold/0-255.pbf",
    );
  });

  it("asks for a list of fonts the way the map does, commas and all", () => {
    const layers = [
      { layout: { "text-font": ["Noto Sans Regular", "Arial Unicode MS"] } },
    ];
    const { assets } = planOfflineMap({ ...style, layers }, planet, island, 14);
    expect(assets).toContain(
      "https://tiles.example.org/fonts/Noto%20Sans%20Regular,Arial%20Unicode%20MS/0-255.pbf",
    );
  });

  it("refuses an area over the provider's limit", () => {
    const state = { west: -52, south: -4, east: -46, north: 0 };
    expect(() => planOfflineMap(style, planet, state, 14)).toThrow(
      String(OFFLINE_LIMITS.tiles),
    );
  });

  it("refuses a style whose tile list was not fetched", () => {
    expect(() => planOfflineMap(style, {}, island, 14)).toThrow(/openmaptiles/);
  });
});
