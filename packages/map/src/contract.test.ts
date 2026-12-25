import { describe, expect, it } from "vitest";

import {
  bboxSchema,
  latLngSchema,
  lineStringSchema,
  mapMarkerSchema,
  mapModes,
  mapViewPropsSchema,
  tileSourceSchema,
} from "./contract";

const cotijuba = { lat: -1.236, lng: -48.558 };

const tiles = {
  styleUrl: "https://tiles.example.org/styles/basic.json",
  attribution: "© OpenStreetMap contributors",
};

describe("latLngSchema", () => {
  it("accepts a coordinate", () => {
    expect(latLngSchema.safeParse(cotijuba).success).toBe(true);
  });

  it.each<[unknown, string]>([
    [{ lat: 91, lng: 0 }, "latitude above 90"],
    [{ lat: -91, lng: 0 }, "latitude below -90"],
    [{ lat: 0, lng: 181 }, "longitude above 180"],
    [{ lat: Number.NaN, lng: 0 }, "NaN"],
    [{ lat: 0, lng: Number.POSITIVE_INFINITY }, "infinity"],
    [{ lat: "-1.2", lng: -48.5 }, "string latitude"],
  ])("rejects %j (%s)", (value) => {
    expect(latLngSchema.safeParse(value).success).toBe(false);
  });
});

describe("bboxSchema", () => {
  it("accepts west < east and south < north", () => {
    const box = { west: -48.6, south: -1.3, east: -48.5, north: -1.2 };
    expect(bboxSchema.safeParse(box).success).toBe(true);
  });

  it.each([
    [{ west: -48.5, south: -1.3, east: -48.6, north: -1.2 }, "west >= east"],
    [{ west: -48.6, south: -1.2, east: -48.5, north: -1.3 }, "south >= north"],
    [{ west: -48.6, south: -1.3, east: -48.6, north: -1.2 }, "zero width"],
    [{ west: -200, south: -1.3, east: -48.5, north: -1.2 }, "out of range"],
  ])("rejects %j (%s)", (value) => {
    expect(bboxSchema.safeParse(value).success).toBe(false);
  });
});

describe("lineStringSchema", () => {
  it("accepts GeoJSON [lng, lat] and [lng, lat, elevation] positions", () => {
    const line = {
      type: "LineString",
      coordinates: [
        [-43.9, -19.9, 1200],
        [-43.91, -19.91, 1250.5],
      ],
    };
    expect(lineStringSchema.safeParse(line).success).toBe(true);
  });

  it.each<[unknown, string]>([
    [{ type: "LineString", coordinates: [[-43.9, -19.9]] }, "one position"],
    [{ type: "Point", coordinates: [-43.9, -19.9] }, "wrong type"],
    [
      {
        type: "LineString",
        coordinates: [
          [-19.9, -200],
          [-43.9, -19.9],
        ],
      },
      "latitude out of range (lng/lat swapped)",
    ],
    [
      {
        type: "LineString",
        coordinates: [[-43.9], [-43.91, -19.91]],
      },
      "short position",
    ],
    [
      {
        type: "LineString",
        coordinates: [
          [-43.9, -19.9, 1, 2],
          [-43.91, -19.91],
        ],
      },
      "four-value position",
    ],
  ])("rejects %j (%s)", (value) => {
    expect(lineStringSchema.safeParse(value).success).toBe(false);
  });
});

describe("mapMarkerSchema", () => {
  it("accepts a marker with a slug id", () => {
    const marker = { id: "praia-do-farol", position: cotijuba };
    expect(mapMarkerSchema.safeParse(marker).success).toBe(true);
  });

  it("rejects a marker without a slug id", () => {
    const marker = { id: "Praia do Farol", position: cotijuba };
    expect(mapMarkerSchema.safeParse(marker).success).toBe(false);
  });
});

describe("tileSourceSchema", () => {
  it("accepts an https style with attribution", () => {
    expect(tileSourceSchema.safeParse(tiles).success).toBe(true);
  });

  it.each([
    [{ ...tiles, attribution: "" }, "empty attribution"],
    [{ ...tiles, attribution: "   " }, "blank attribution"],
    [{ ...tiles, styleUrl: "http://tiles.example.org/s.json" }, "plain http"],
    [
      { ...tiles, styleUrl: "https://tile.openstreetmap.org/style.json" },
      "direct OSMF tile host",
    ],
    [
      { ...tiles, styleUrl: "https://a.tile.openstreetmap.org/style.json" },
      "OSMF tile subdomain",
    ],
    [
      { ...tiles, styleUrl: "https://%74ile.openstreetmap.org/style.json" },
      "percent-encoded OSMF host",
    ],
    [
      { ...tiles, styleUrl: "https://tile.openstreetmap.org./style.json" },
      "OSMF host with a trailing dot",
    ],
    [
      { ...tiles, styleUrl: "https://TILE.OpenStreetMap.org/style.json" },
      "OSMF host in mixed case",
    ],
    [
      {
        ...tiles,
        styleUrl: "https://user@tile.openstreetmap.org:443/style.json",
      },
      "OSMF host behind userinfo and port",
    ],
  ])("rejects %s", (value) => {
    expect(tileSourceSchema.safeParse(value).success).toBe(false);
  });
});

describe("mapViewPropsSchema", () => {
  const box = { west: -48.6, south: -1.3, east: -48.5, north: -1.2 };
  const props = {
    mode: "interactive",
    center: cotijuba,
    zoom: 13,
    markers: [{ id: "praia-do-farol", position: cotijuba }],
    tiles,
  };

  it("offers exactly the interactive and static modes", () => {
    expect([...mapModes]).toEqual(["interactive", "static"]);
  });

  it("accepts interactive props", () => {
    expect(mapViewPropsSchema.safeParse(props).success).toBe(true);
  });

  it("accepts a still picture of the site itself", () => {
    const still = { url: "/map/cotijuba.webp", bounds: box };
    expect(mapViewPropsSchema.safeParse({ ...props, still }).success).toBe(
      true,
    );
  });

  it("accepts static mode without a tile source", () => {
    const parsed = mapViewPropsSchema.safeParse({
      ...props,
      mode: "static",
      tiles: undefined,
    });
    expect(parsed.success).toBe(true);
  });

  it("requires a tile source in interactive mode", () => {
    const parsed = mapViewPropsSchema.safeParse({ ...props, tiles: undefined });
    expect(parsed.success).toBe(false);
  });

  it.each<[unknown, string]>([
    [{ ...props, zoom: -1 }, "negative zoom"],
    [{ ...props, zoom: 23 }, "zoom above 22"],
    [
      {
        ...props,
        still: { url: "https://other.example.org/map.webp", bounds: box },
      },
      "a still picture on another host",
    ],
    [
      { ...props, still: { url: "//other.example.org/map.webp", bounds: box } },
      "a still picture on another host, without a scheme",
    ],
    [{ ...props, mode: "satellite" }, "unknown mode"],
    [
      {
        ...props,
        markers: [
          { id: "praia-do-farol", position: cotijuba },
          { id: "praia-do-farol", position: cotijuba },
        ],
      },
      "duplicate marker ids",
    ],
  ])("rejects %s", (value) => {
    expect(mapViewPropsSchema.safeParse(value).success).toBe(false);
  });
});
