import { destinations } from "@guia-la/core";

import cotijubaBoats from "../../cotijuba/boats.json";
import cotijubaCategories from "../../cotijuba/categories.json";
import cotijubaDestination from "../../cotijuba/destination.json";
import cotijubaPlaces from "../../cotijuba/places.json";
import cotijubaTides from "../../cotijuba/tides.json";
import { createFixtureProfile } from "../profile";

/** Cotijuba-only static imports: dedicated bundles never include Serra JSON. */
const profile = createFixtureProfile(destinations.cotijuba, {
  destination: cotijubaDestination,
  categories: cotijubaCategories,
  places: cotijubaPlaces,
  boats: cotijubaBoats,
  tides: cotijubaTides,
});

export const destinationId = profile.destinationId;
export const fixtureFiles = profile.fixtureFiles;
export const loadDestination = profile.loadDestination;
export const loadBoats = profile.loadBoats;
export const loadTides = profile.loadTides;
