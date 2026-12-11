import type {
  BoatSchedule,
  DestinationData,
  Result,
  TideSeries,
} from "@guia-la/core";

import cotijubaBoats from "../cotijuba/boats.json";
import cotijubaCategories from "../cotijuba/categories.json";
import cotijubaDestination from "../cotijuba/destination.json";
import cotijubaPlaces from "../cotijuba/places.json";
import cotijubaTides from "../cotijuba/tides.json";
import serraCategories from "../serra/categories.json";
import serraDestination from "../serra/destination.json";
import serraPlaces from "../serra/places.json";

import {
  parseBoatSchedules,
  parseDestinationDataset,
  parseTideSeries,
} from "./parse";

/**
 * Static imports (Metro-safe: no fs) of the two synthetic fixture sets.
 * Static JSON imports also survive the static web export, where data loaders
 * run at build time.
 */
const DATASETS: Record<
  string,
  { destination: unknown; categories: unknown; places: unknown }
> = {
  cotijuba: {
    destination: cotijubaDestination,
    categories: cotijubaCategories,
    places: cotijubaPlaces,
  },
  serra: {
    destination: serraDestination,
    categories: serraCategories,
    places: serraPlaces,
  },
};

export type FixtureDestinationKey = "cotijuba" | "serra";

/**
 * Load and validate one destination's fixture set. Always returns a Result —
 * malformed data never throws into UI code.
 */
export function loadDestination(id: string): Result<DestinationData> {
  const dataset = DATASETS[id];
  if (!dataset) {
    return {
      ok: false,
      error: {
        message: `unknown destination "${id}" (available: ${Object.keys(DATASETS).join(", ")})`,
      },
    };
  }
  return parseDestinationDataset(dataset);
}

/**
 * Boat and tide files are per destination, like places.json. Only Cotijuba
 * ships them in PR 05-3; Serra has no water journey in its fixture set.
 */
const BOAT_FILES: Record<string, unknown> = { cotijuba: cotijubaBoats };
const TIDE_FILES: Record<string, unknown> = { cotijuba: cotijubaTides };

export function loadBoats(id: string): Result<BoatSchedule[]> {
  const raw = BOAT_FILES[id];
  if (raw === undefined) {
    return {
      ok: false,
      error: {
        message: `unknown destination "${id}" for boats (available: ${Object.keys(BOAT_FILES).join(", ")})`,
      },
    };
  }
  return parseBoatSchedules(raw);
}

export function loadTides(id: string): Result<TideSeries[]> {
  const raw = TIDE_FILES[id];
  if (raw === undefined) {
    return {
      ok: false,
      error: {
        message: `unknown destination "${id}" for tides (available: ${Object.keys(TIDE_FILES).join(", ")})`,
      },
    };
  }
  return parseTideSeries(raw);
}
