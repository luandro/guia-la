import { resolveContent, type Locale } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing";

import en from "../src/i18n/locales/en.json";

/** Copy the journeys assert on comes from the catalog, never retyped here. */
export const copy = en;

const places = loadFixture("cotijuba", "places");
const destination = loadFixture("cotijuba", "destination");

/** Fixture places with the content the given locale renders (with fallback). */
export function placesFor(locale: Locale) {
  return places.map((place) => ({
    slug: place.slug,
    verifiedAt: place.verifiedAt,
    content: resolveContent(place, locale, destination.defaultLocale),
  }));
}

/** Time-to-useful budget when the backend is down (spec 05-4). */
export const BACKEND_DOWN_BUDGET_MS = 5_000;
