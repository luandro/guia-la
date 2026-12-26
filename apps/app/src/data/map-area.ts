import type { DestinationKey } from "@/config/env";

/**
 * The part of the world each destination's map shows. Visitors can pan inside
 * `bounds` and no further, and "Save for offline" keeps exactly that area.
 */
export interface MapArea {
  center: { lat: number; lng: number };
  zoom: number;
  bounds: { west: number; south: number; east: number; north: number };
}

export const MAP_AREAS: Record<DestinationKey, MapArea> = {
  // The island, and the water across to the Icoaraci pier in Belém.
  cotijuba: {
    center: { lat: -1.25, lng: -48.557 },
    zoom: 12.5,
    bounds: { west: -48.64, south: -1.33, east: -48.45, north: -1.17 },
  },
  // Synthetic demo destination: the box around its made-up places.
  serra: {
    center: { lat: -8.025, lng: -41.452 },
    zoom: 12.5,
    bounds: { west: -41.55, south: -8.12, east: -41.35, north: -7.93 },
  },
};
