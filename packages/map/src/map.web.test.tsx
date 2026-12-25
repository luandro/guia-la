// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { tileSourceSchema } from "./contract";
import { openFreeMapLiberty } from "./tile-sources";

type Handler = (event?: unknown) => void;

const maps: FakeMap[] = [];
const markers: FakeMarker[] = [];

class FakeMap {
  options: Record<string, unknown>;
  handlers = new Map<string, Handler[]>();
  sources: Array<[string, unknown]> = [];
  layers: unknown[] = [];
  styles: unknown[] = [];
  removed = false;
  constructor(options: Record<string, unknown>) {
    this.options = options;
    maps.push(this);
  }
  on(event: string, handler: Handler) {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), handler]);
    return this;
  }
  emit(event: string, payload?: unknown) {
    for (const handler of this.handlers.get(event) ?? []) handler(payload);
  }
  setStyle(style: unknown) {
    this.styles.push(style);
    this.sources = [];
    this.layers = [];
  }
  getSource(id: string) {
    return this.sources.find(([sourceId]) => sourceId === id)?.[1];
  }
  addSource(id: string, source: unknown) {
    this.sources.push([id, source]);
  }
  addLayer(layer: unknown) {
    this.layers.push(layer);
  }
  remove() {
    this.removed = true;
  }
}

class FakeMarker {
  element: HTMLElement;
  lngLat: [number, number] | undefined;
  map: FakeMap | undefined;
  constructor(options: { element: HTMLElement }) {
    this.element = options.element;
    markers.push(this);
  }
  setLngLat(lngLat: [number, number]) {
    this.lngLat = lngLat;
    return this;
  }
  addTo(map: FakeMap) {
    this.map = map;
    return this;
  }
  remove() {}
}

const library = vi.hoisted(() => ({ worker: "", noWebGl: false }));
vi.mock("maplibre-gl", () => ({
  Map: function (options: Record<string, unknown>) {
    if (library.noWebGl) throw new Error("Failed to initialize WebGL");
    return new FakeMap(options);
  },
  Marker: FakeMarker,
  setWorkerUrl: (url: string) => (library.worker = url),
}));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

const { MapView } = await import("./map.web");

const farol = { id: "praia-do-farol", position: { lat: -1.23, lng: -48.55 } };
const vai = { id: "vai-quem-quer", position: { lat: -1.26, lng: -48.54 } };

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  library.noWebGl = false;
  maps.length = 0;
  markers.length = 0;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(props: Record<string, unknown>) {
  act(() => {
    root.render(createElement(MapView, props as never));
  });
}

const base = {
  mode: "interactive",
  center: { lat: -1.24, lng: -48.55 },
  zoom: 13,
  markers: [farol, vai],
  tiles: openFreeMapLiberty,
};

describe("openFreeMapLiberty", () => {
  it("is a valid tile source on OpenFreeMap with OSM attribution", () => {
    expect(tileSourceSchema.safeParse(openFreeMapLiberty).success).toBe(true);
    expect(openFreeMapLiberty.styleUrl).toBe(
      "https://tiles.openfreemap.org/styles/liberty",
    );
    expect(openFreeMapLiberty.attribution).toMatch(/OpenStreetMap/);
    expect(openFreeMapLiberty.attribution).toMatch(/OpenMapTiles/);
  });
});

describe("web MapView", () => {
  it("creates one MapLibre map with the style, center, zoom and attribution", () => {
    render(base);
    expect(maps).toHaveLength(1);
    const options = maps[0]!.options;
    expect(options.style).toBe(openFreeMapLiberty.styleUrl);
    expect(options.center).toEqual([-48.55, -1.24]);
    expect(options.zoom).toBe(13);
    expect(options.attributionControl).toEqual({
      customAttribution: openFreeMapLiberty.attribution,
    });
    expect(options.container).toBeInstanceOf(HTMLElement);
  });

  it("places one marker per place at [lng, lat]", () => {
    render(base);
    expect(markers.map((m) => m.lngLat)).toEqual([
      [-48.55, -1.23],
      [-48.54, -1.26],
    ]);
    expect(markers.every((m) => m.map === maps[0])).toBe(true);
  });

  it("reports the marker id when a marker is pressed", () => {
    const onMarkerPress = vi.fn();
    render({ ...base, onMarkerPress });
    act(() => markers[1]!.element.click());
    expect(onMarkerPress).toHaveBeenCalledWith("vai-quem-quer");
  });

  it("makes markers keyboard-reachable buttons", () => {
    render(base);
    expect(markers[0]!.element.tagName).toBe("BUTTON");
    expect(markers[0]!.element.getAttribute("data-marker-id")).toBe(
      "praia-do-farol",
    );
  });

  it("names each pin after its place", () => {
    render({ ...base, markers: [{ ...farol, label: "Praia do Farol" }] });
    expect(markers[0]!.element.getAttribute("aria-label")).toBe(
      "Praia do Farol",
    );
  });

  it("highlights the chosen pin without drawing the map again", () => {
    render(base);
    render({ ...base, selectedId: "vai-quem-quer" });
    expect(maps).toHaveLength(1);
    const pressed = () =>
      markers.map((m) => m.element.getAttribute("aria-pressed"));
    expect(pressed()).toEqual(["false", "true"]);
    render({ ...base, selectedId: undefined });
    expect(pressed()).toEqual(["false", "false"]);
  });

  it("keeps the visitor inside the area", () => {
    const bounds = { west: -48.6, south: -1.3, east: -48.5, north: -1.2 };
    render({ ...base, bounds });
    expect(maps[0]!.options.maxBounds).toEqual([
      [-48.6, -1.3],
      [-48.5, -1.2],
    ]);
  });

  it("loads its worker from the site", () => {
    expect(library.worker).toMatch(/^\/map\/.+\.mjs$/);
  });

  it("draws the still picture in place when the tiles cannot be reached", () => {
    const still = {
      url: "/map/cotijuba.webp",
      bounds: { west: -48.6, south: -1.3, east: -48.5, north: -1.2 },
    };
    render({ ...base, still });
    act(() => maps[0]!.emit("error", { error: new Error("offline") }));
    expect(maps[0]!.styles).toEqual([
      {
        version: 8,
        sources: {
          still: {
            type: "image",
            url: still.url,
            coordinates: [
              [-48.6, -1.2],
              [-48.5, -1.2],
              [-48.5, -1.3],
              [-48.6, -1.3],
            ],
          },
        },
        layers: [{ id: "still", type: "raster", source: "still" }],
      },
    ]);
  });

  it("says so when the browser cannot draw a map", () => {
    library.noWebGl = true;
    const onMapUnavailable = vi.fn();
    const onTilesUnavailable = vi.fn();
    render({ ...base, onMapUnavailable, onTilesUnavailable });
    expect(onMapUnavailable).toHaveBeenCalledTimes(1);
    expect(onTilesUnavailable).not.toHaveBeenCalled();
  });

  it("adds trail lines as GeoJSON once the style loads", () => {
    const line = {
      type: "LineString",
      coordinates: [
        [-43.9, -19.9],
        [-43.91, -19.91],
      ],
    };
    render({ ...base, lines: [line] });
    expect(maps[0]!.sources).toHaveLength(0);
    act(() => maps[0]!.emit("style.load"));
    expect(maps[0]!.sources).toEqual([
      ["guia-la-line-0", { type: "geojson", data: line }],
    ]);
    expect(maps[0]!.layers).toHaveLength(1);
  });

  it("keeps trail lines when the remote style fails to load", () => {
    const line = {
      type: "LineString",
      coordinates: [
        [-43.9, -19.9],
        [-43.91, -19.91],
      ],
    };
    const onTilesUnavailable = vi.fn();
    render({ ...base, lines: [line], onTilesUnavailable });
    act(() => maps[0]!.emit("error", { error: new Error("style 503") }));
    expect(onTilesUnavailable).toHaveBeenCalledTimes(1);
    expect(maps[0]!.styles).toEqual([{ version: 8, sources: {}, layers: [] }]);
    act(() => maps[0]!.emit("style.load"));
    expect(maps[0]!.sources).toEqual([
      ["guia-la-line-0", { type: "geojson", data: line }],
    ]);
  });

  it("keeps the remote style when only tiles fail after it loaded", () => {
    render(base);
    act(() => maps[0]!.emit("style.load"));
    act(() => maps[0]!.emit("error", { error: new Error("tile 503") }));
    expect(maps[0]!.styles).toEqual([]);
  });

  it("tells the caller when tiles fail and keeps markers usable", () => {
    const onTilesUnavailable = vi.fn();
    const onMarkerPress = vi.fn();
    render({ ...base, onTilesUnavailable, onMarkerPress });
    act(() => maps[0]!.emit("error", { error: new Error("tile 503") }));
    expect(onTilesUnavailable).toHaveBeenCalledTimes(1);
    act(() => maps[0]!.emit("error", { error: new Error("tile 503") }));
    expect(onTilesUnavailable).toHaveBeenCalledTimes(1);
    act(() => markers[0]!.element.click());
    expect(onMarkerPress).toHaveBeenCalledWith("praia-do-farol");
  });

  it("removes the map on unmount", () => {
    render(base);
    act(() => root.render(createElement("div")));
    expect(maps[0]!.removed).toBe(true);
  });

  it("creates no MapLibre map in static mode", () => {
    render({ ...base, mode: "static" });
    expect(maps).toHaveLength(0);
  });

  it("refuses props that break the contract", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() =>
      render({
        ...base,
        tiles: {
          ...openFreeMapLiberty,
          styleUrl: "https://tile.openstreetmap.org/x.json",
        },
      }),
    ).toThrow();
    spy.mockRestore();
    expect(maps).toHaveLength(0);
  });
});
