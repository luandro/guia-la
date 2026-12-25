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

import type { StyleSpecification } from "maplibre-gl";

import {
  type MapViewProps,
  type StillMap,
  mapViewPropsSchema,
} from "./contract";
import { MAP_WORKER_URL } from "./worker-url";

// MapLibre looks for its worker file beside its own module, which a bundle
// does not have. tools/map-assets copies that file into the site.
setWorkerUrl(MAP_WORKER_URL);

/** What is drawn without the tile source: the still picture, or nothing. */
function localStyle(still: StillMap | undefined): StyleSpecification {
  if (!still) return { version: 8, sources: {}, layers: [] };
  const { west, south, east, north } = still.bounds;
  return {
    version: 8,
    sources: {
      still: {
        type: "image",
        url: still.url,
        coordinates: [
          [west, north],
          [east, north],
          [east, south],
          [west, south],
        ],
      },
    },
    layers: [{ id: "still", type: "raster", source: "still" }],
  };
}

const PIN = "guia-la-pin";
// 44px touch area around a drawn pin whose tip is the place itself. Colors
// come from the page through custom properties, so the pin follows the theme.
const PIN_CSS = `
.${PIN}{appearance:none;background:none;border:0;padding:0;width:44px;height:44px;cursor:pointer;color:var(--guia-pin,#0b6b5b)}
.${PIN} svg{display:block;width:32px;height:44px;margin:0 auto;filter:drop-shadow(0 1px 2px rgb(0 0 0/.4))}
.${PIN}[aria-pressed="true"]{color:var(--guia-pin-selected,#b3401a);z-index:1}
.${PIN}[aria-pressed="true"] svg{transform:scale(1.2);transform-origin:50% 100%}
.${PIN}:focus-visible{outline:3px solid currentColor;outline-offset:2px;border-radius:8px}
`;
const PIN_SVG =
  '<svg viewBox="0 0 32 44" aria-hidden="true"><path fill="currentColor" stroke="#fff" stroke-width="2" d="M16 43C16 43 30 26 30 15A14 14 0 0 0 2 15C2 26 16 43 16 43Z"/><circle cx="16" cy="15" r="5" fill="#fff"/></svg>';

export function MapView(props: MapViewProps) {
  const {
    onMarkerPress,
    onTilesUnavailable,
    onMapUnavailable,
    selectedId,
    ...data
  } = props;
  const parsed = mapViewPropsSchema.parse(data);
  const container = useRef<HTMLDivElement>(null);
  const handlers = useRef({
    onMarkerPress,
    onTilesUnavailable,
    onMapUnavailable,
  });
  handlers.current = { onMarkerPress, onTilesUnavailable, onMapUnavailable };
  const key = JSON.stringify(parsed);
  const pins = useRef(new Map<string, HTMLButtonElement>());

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
    // local style: the still picture where the site has one, and in any case
    // the locally supplied trail lines (phase 08 spec).
    let styleLoaded = false;
    let fellBack = false;
    let reported = false;
    map.on("error", () => {
      if (!styleLoaded && !fellBack) {
        fellBack = true;
        map.setStyle(localStyle(parsed.still));
      }
      if (reported) return;
      reported = true;
      handlers.current.onTilesUnavailable?.();
    });

    map.on("style.load", () => {
      styleLoaded = true;
      (parsed.lines ?? []).forEach((line, index) => {
        const id = `guia-la-line-${index}`;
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

    const placed = parsed.markers.map((marker) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = PIN;
      button.dataset.markerId = marker.id;
      button.innerHTML = PIN_SVG;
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

    return () => {
      pins.current.clear();
      placed.forEach((marker) => marker.remove());
      map.remove();
    };
    // `key` (the serialized props) stands in for `parsed`, so a new object
    // with the same data does not rebuild the map.
  }, [key]);

  useEffect(() => {
    for (const [id, pin] of pins.current) {
      pin.setAttribute("aria-pressed", String(id === selectedId));
    }
  }, [selectedId, key]);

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
