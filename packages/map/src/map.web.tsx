/**
 * MapLibre web adapter for @guia-la/map (PR 08-1b). Renders interactive mode
 * only; static mode is the widget's own list and external links (review A4),
 * so this component creates no map for it. It shows no text of its own:
 * attribution comes from the tile source, and a tile failure is reported to
 * the caller, which renders its localized notice while markers stay usable.
 */
import "maplibre-gl/dist/maplibre-gl.css";

import { Map as MapLibreMap, Marker, setWorkerUrl } from "maplibre-gl";
import { createElement, Fragment, useEffect, useRef } from "react";

import { KIND_ICON_PATHS, type CategoryId } from "@guia-la/core";
import type { StyleSpecification } from "maplibre-gl";

import { type MapViewProps, mapViewPropsSchema } from "./contract";
import { MAP_WORKER_URL } from "./worker-url";

// MapLibre looks for its worker file beside its own module, which a bundle
// does not have. tools/map-assets copies that file into the site.
setWorkerUrl(MAP_WORKER_URL);

/** What is drawn without the tile source: nothing under the pins. */
const LOCAL_STYLE: StyleSpecification = { version: 8, sources: {}, layers: [] };

const LINE = "guia-la-line-";
const PIN = "guia-la-pin";
// 44px touch area around a drawn pin whose tip is the place itself. Colors
// come from the page through custom properties, so the pin follows the theme.
const PIN_CSS = `
.${PIN}{appearance:none;background:none;border:0;padding:0;width:44px;height:44px;cursor:pointer;color:var(--guia-pin,#0b6b5b)}
.${PIN} svg{display:block;width:32px;height:44px;margin:0 auto;filter:drop-shadow(0 1px 2px rgb(0 0 0/.4))}
.${PIN}[aria-pressed="true"]{color:var(--guia-pin-selected,#b3401a);z-index:1}
.${PIN}[aria-pressed="true"] svg{transform:scale(1.22);transform-origin:50% 100%;filter:drop-shadow(0 3px 6px rgb(0 0 0/.55))}
.${PIN}[aria-pressed="true"] .${PIN}-body{stroke:var(--guia-pin-selected-ring,#111);stroke-width:3.2}
.${PIN}:focus-visible{outline:3px solid currentColor;outline-offset:2px;border-radius:8px}
`;
const DEFAULT_PIN_SVG = `<svg viewBox="0 0 32 44" aria-hidden="true"><path class="${PIN}-body" fill="currentColor" stroke="#fff" stroke-width="2" d="M16 43C16 43 30 26 30 15A14 14 0 0 0 2 15C2 26 16 43 16 43Z"/><circle cx="16" cy="15" r="5" fill="#fff"/></svg>`;

function pinSvg(icon?: CategoryId): string {
  if (!icon) return DEFAULT_PIN_SVG;
  return `<svg viewBox="0 0 32 44" aria-hidden="true"><path class="${PIN}-body" fill="currentColor" stroke="#fff" stroke-width="2" d="M16 43C16 43 30 26 30 15A14 14 0 0 0 2 15C2 26 16 43 16 43Z"/><g transform="translate(8,7) scale(0.6667)" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${KIND_ICON_PATHS[icon]}</g></svg>`;
}

export function MapView(props: MapViewProps) {
  const {
    onMarkerPress,
    onTilesUnavailable,
    onMapDrawn,
    onMapBlank,
    onMapUnavailable,
    selectedId,
    ...data
  } = props;
  const parsed = mapViewPropsSchema.parse(data);
  const container = useRef<HTMLDivElement>(null);
  const handlers = useRef({
    onMarkerPress,
    onTilesUnavailable,
    onMapDrawn,
    onMapBlank,
    onMapUnavailable,
  });
  handlers.current = {
    onMarkerPress,
    onTilesUnavailable,
    onMapDrawn,
    onMapBlank,
    onMapUnavailable,
  };
  const { markers, ...drawing } = parsed;
  // Pins come and go on the same map: a new one would fetch it all again and
  // lose the visitor's place on it.
  const key = JSON.stringify(drawing);
  const pinsKey = JSON.stringify(markers);
  const drawn = useRef<MapLibreMap | null>(null);
  const pins = useRef(new Map<string, HTMLButtonElement>());
  const removePins = useRef(() => {});

  useEffect(() => {
    const element = container.current;
    if (parsed.mode !== "interactive" || !element) return;

    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container: element,
        style: parsed.tiles.styleUrl,
        center: [parsed.center.lng, parsed.center.lat],
        zoom: parsed.zoom,
        attributionControl: { customAttribution: parsed.tiles.attribution },
        ...(parsed.bounds && {
          maxBounds: [
            [parsed.bounds.west, parsed.bounds.south],
            [parsed.bounds.east, parsed.bounds.north],
          ],
        }),
      });
    } catch {
      // An old phone or a locked-down browser without WebGL.
      handlers.current.onMapUnavailable?.();
      return;
    }

    // If the remote style never loads (offline, host down), switch to a
    // local empty style so the pins and the locally supplied trail lines
    // still draw (phase 08 spec).
    let styleLoaded = false;
    let fellBack = false;
    let reported = false;
    // One tile is enough of a map; an idle map asks for nothing more.
    let drew = false;
    let blank = false;
    const drawnNow = () => {
      if (drew) return;
      drew = true;
      handlers.current.onMapDrawn?.();
    };
    map.on("data", (event) => {
      if (event.dataType !== "source" || !event.tile) return;
      // The trail lines are ours: they draw with no signal at all.
      if (event.sourceId?.startsWith(LINE)) return;
      if (event.tile.state === "loaded") drawnNow();
    });
    map.on("idle", () => {
      // Quiet with nothing failed: a style may need no tiles.
      if (!reported) drawnNow();
      if (drew || blank) return;
      blank = true;
      handlers.current.onMapBlank?.();
    });
    map.on("error", () => {
      if (!styleLoaded && !fellBack) {
        fellBack = true;
        map.setStyle(LOCAL_STYLE);
      }
      if (reported) return;
      reported = true;
      handlers.current.onTilesUnavailable?.();
    });

    map.on("style.load", () => {
      styleLoaded = true;
      (parsed.lines ?? []).forEach((line, index) => {
        const id = `${LINE}${index}`;
        if (map.getSource(id)) return;
        map.addSource(id, { type: "geojson", data: line });
        map.addLayer({
          id,
          type: "line",
          source: id,
          paint: { "line-width": 3 },
        });
      });
    });

    drawn.current = map;
    return () => {
      removePins.current();
      drawn.current = null;
      map.remove();
    };
    // `key` (the serialized props) stands in for `parsed`, so a new object
    // with the same data does not rebuild the map.
  }, [key]);

  useEffect(() => {
    const map = drawn.current;
    if (!map) return;
    const placed = markers.map((marker) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = PIN;
      button.dataset.markerId = marker.id;
      if (marker.icon) button.dataset.markerKind = marker.icon;
      if (marker.color) {
        button.style.setProperty("--guia-pin", marker.color);
        button.style.setProperty("--guia-pin-selected", marker.color);
      }
      button.innerHTML = pinSvg(marker.icon);
      button.setAttribute("aria-pressed", "false");
      if (marker.label) button.setAttribute("aria-label", marker.label);
      button.addEventListener("click", () =>
        handlers.current.onMarkerPress?.(marker.id),
      );
      pins.current.set(marker.id, button);
      return new Marker({ element: button, anchor: "bottom" })
        .setLngLat([marker.position.lng, marker.position.lat])
        .addTo(map);
    });
    // The map's own clean-up may come first, and it takes the pins with it.
    removePins.current = () => {
      placed.splice(0).forEach((marker) => marker.remove());
      pins.current.clear();
    };
    return () => removePins.current();
  }, [key, pinsKey]);

  useEffect(() => {
    for (const [id, pin] of pins.current) {
      pin.setAttribute("aria-pressed", String(id === selectedId));
    }
  }, [selectedId, key, pinsKey]);

  if (parsed.mode !== "interactive") return null;
  return createElement(
    Fragment,
    null,
    createElement("style", null, PIN_CSS),
    createElement("div", {
      ref: container,
      style: { width: "100%", height: "100%" },
    }),
  );
}
