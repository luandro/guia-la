/**
 * MapLibre web adapter for @guia-la/map (PR 08-1b). Renders interactive mode
 * only; static mode is the widget's own list and external links (review A4),
 * so this component creates no map for it. It shows no text of its own:
 * attribution comes from the tile source, and a tile failure is reported to
 * the caller, which renders its localized notice while markers stay usable.
 */
import "maplibre-gl/dist/maplibre-gl.css";

import { Map as MapLibreMap, Marker } from "maplibre-gl";
import { createElement, useEffect, useRef } from "react";

import { type MapViewProps, mapViewPropsSchema } from "./contract";

const EMPTY_STYLE = { version: 8 as const, sources: {}, layers: [] };

export type WebMapViewProps = MapViewProps & {
  /** Called once when the style or tiles fail to load. */
  onTilesUnavailable?: () => void;
};

export function MapView(props: WebMapViewProps) {
  const { onMarkerPress, onTilesUnavailable, ...data } = props;
  const parsed = mapViewPropsSchema.parse(data);
  const container = useRef<HTMLDivElement>(null);
  const handlers = useRef({ onMarkerPress, onTilesUnavailable });
  handlers.current = { onMarkerPress, onTilesUnavailable };
  const key = JSON.stringify(parsed);

  useEffect(() => {
    const element = container.current;
    if (parsed.mode !== "interactive" || !element) return;

    const map = new MapLibreMap({
      container: element,
      style: parsed.tiles.styleUrl,
      center: [parsed.center.lng, parsed.center.lat],
      zoom: parsed.zoom,
      attributionControl: { customAttribution: parsed.tiles.attribution },
    });

    // If the remote style never loads (offline, host down), switch to an
    // empty local style so locally supplied trail lines still draw; the
    // basemap degrades on its own (phase 08 spec).
    let styleLoaded = false;
    let fellBack = false;
    let reported = false;
    map.on("error", () => {
      if (!styleLoaded && !fellBack) {
        fellBack = true;
        map.setStyle(EMPTY_STYLE);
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
      button.dataset.markerId = marker.id;
      button.addEventListener("click", () =>
        handlers.current.onMarkerPress?.(marker.id),
      );
      return new Marker({ element: button })
        .setLngLat([marker.position.lng, marker.position.lat])
        .addTo(map);
    });

    return () => {
      placed.forEach((marker) => marker.remove());
      map.remove();
    };
    // `key` (the serialized props) stands in for `parsed`, so a new object
    // with the same data does not rebuild the map.
  }, [key]);

  if (parsed.mode !== "interactive") return null;
  return createElement("div", {
    ref: container,
    style: { width: "100%", height: "100%" },
  });
}
