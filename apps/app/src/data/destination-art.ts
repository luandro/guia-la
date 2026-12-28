import type { ImageSource } from "expo-image";

import type { CategoryId, Vehicle } from "@guia-la/core";

import crossing from "../../assets/art/crossing.svg";
import cotijubaMap from "../../assets/art/cotijuba-map.svg";
import attraction from "../../assets/art/kind-attraction.svg";
import beach from "../../assets/art/kind-beach.svg";
import culture from "../../assets/art/kind-culture.svg";
import mototaxi from "../../assets/art/mototaxi.svg";
import pier from "../../assets/art/pier.svg";
import restaurant from "../../assets/art/kind-restaurant.svg";
import service from "../../assets/art/kind-service.svg";
import stay from "../../assets/art/kind-stay.svg";
import trail from "../../assets/art/kind-trail.svg";
import moto from "../../assets/art/vehicle-moto.svg";
import motorrete from "../../assets/art/vehicle-motorrete.svg";
import type { DestinationKey } from "@/config/env";

/** What a drawing is to the image component: a bundled file. */
export type Drawing = ImageSource | number | string;

export interface Point {
  lat: number;
  lng: number;
}

/**
 * A destination's own drawn map. `lng` and `lat` are the edges of the
 * drawing, so a place's real position gives its spot on it.
 */
export interface DrawnMap {
  drawing: Drawing;
  /** Width over height. */
  ratio: number;
  lng: readonly [west: number, east: number];
  lat: readonly [north: number, south: number];
  /** Where the boats arrive. */
  pier?: Point;
  /** Who made the map data that the outline follows. */
  credit: string;
}

/**
 * Cotijuba follows the coastline and main roads of OpenStreetMap, read at
 * zoom 14, where a degree is 10,415.9 units of the drawing's grid.
 */
export const DRAWN_MAPS: Partial<Record<DestinationKey, DrawnMap>> = {
  cotijuba: {
    drawing: cotijubaMap,
    ratio: 390 / 534,
    lng: [-48.5696, -48.5133],
    lat: [-1.2012, -1.2783],
    pier: { lat: -1.2718, lng: -48.5546 },
    credit: "© OpenStreetMap contributors",
  },
};

/** Where a position falls on the map, from 0 to 1 each way; null outside. */
export function spotOn(
  map: Pick<DrawnMap, "lng" | "lat">,
  { lat, lng }: Point,
): { x: number; y: number } | null {
  const x = (lng - map.lng[0]) / (map.lng[1] - map.lng[0]);
  const y = (lat - map.lat[0]) / (map.lat[1] - map.lat[0]);
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
}

/** The drawings at the top of a destination's boats, tides and moto-taxi pages. */
export const PAGE_DRAWINGS: Partial<
  Record<DestinationKey, { boats: Drawing; tides: Drawing; mototaxi: Drawing }>
> = {
  cotijuba: { boats: crossing, tides: pier, mototaxi },
};

/** The drawing that stands in for a photo a place doesn't have yet. */
export const KIND_DRAWINGS: Record<CategoryId, Drawing> = {
  beach,
  restaurant,
  stay,
  waterfall: trail,
  trail,
  culture,
  attraction,
  service,
};

/** What a driver drives. */
export const VEHICLE_DRAWINGS: Record<Vehicle, Drawing> = { moto, motorrete };
