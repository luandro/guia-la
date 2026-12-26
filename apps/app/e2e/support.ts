import { resolveContent, type Locale } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing";
import type { Page, TestInfo } from "@playwright/test";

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

/**
 * After a failed journey, print where the page was and what it showed: the
 * CI log then explains the failure without the report artifact.
 */
export async function logPageOnFailure(
  { page }: { page: Page },
  info: TestInfo,
): Promise<void> {
  if (info.status === info.expectedStatus) return;
  const shown = await page
    .locator("body")
    .ariaSnapshot({ timeout: 5_000 })
    .catch((error: unknown) => String(error));
  console.log(
    `page at failure: ${page.url()}\n${shown === "" ? "(blank page)" : shown}`,
  );
}
