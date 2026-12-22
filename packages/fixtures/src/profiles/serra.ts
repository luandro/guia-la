import { destinations } from "@guia-la/core";

import serraCategories from "../../serra/categories.json";
import serraDestination from "../../serra/destination.json";
import serraPlaces from "../../serra/places.json";
import { createFixtureProfile } from "../profile";

/** Serra-only static imports: dedicated bundles never include Cotijuba JSON. */
const profile = createFixtureProfile(destinations.serra, {
  destination: serraDestination,
  categories: serraCategories,
  places: serraPlaces,
});

export const destinationId = profile.destinationId;
export const fixtureFiles = profile.fixtureFiles;
export const loadDestination = profile.loadDestination;
export const loadBoats = profile.loadBoats;
export const loadTides = profile.loadTides;
