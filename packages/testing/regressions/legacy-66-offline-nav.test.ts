// @vitest-environment happy-dom
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";
import { flagshipRegistry } from "@guia-la/testing/widgets";

import cotijuba from "../../../destinations/cotijuba/destination";
import { createT } from "../../../apps/app/src/i18n";

/**
 * Trap `legacy-66-offline-nav` (legacy issue #66).
 *
 * Failure class: navigation is blocked on `navigator.onLine`, which reports
 * the device's link, not backend health. The honest behaviour is that offline
 * is a freshness hint: the bundled journey still loads, and the hint changes
 * without turning the screen into a gate.
 *
 * This trap renders the real Places list (route + hook + reducer + UI
 * primitives) with the app offline and asserts the loaded content and the
 * offline hint are visible together. Only the data seam, the router and the
 * safe-area inset provider are mocked; `navigator.onLine` is the real
 * happy-dom flag, so `isOnline` runs the production code path. A regression
 * that gates the loaded branch on `state.offline` therefore turns this red.
 */

vi.mock("@/data/destination", async () => {
  const { loadFixture: load } = await import("@guia-la/testing/fixtures");
  const value = {
    destination: load("cotijuba", "destination"),
    categories: load("cotijuba", "categories"),
    places: load("cotijuba", "places"),
  };
  return { getJourneyDataset: () => ({ ok: true as const, value }) };
});

// Every destination's widgets, whatever profile was composed last.
vi.mock("@/generated/registry", async () => ({
  registry: (await import("@guia-la/testing/widgets")).flagshipRegistry,
}));

// This trap lives in packages/testing, which does not resolve the app's
// native dependencies. Mock the router and the safe-area provider through the
// app's own node_modules path so the mock id matches what the route imports;
// the mock replaces the module, it does not change its behaviour.
vi.mock("../../../apps/app/node_modules/expo-router", async () => {
  const { createElement } = await import("react");
  return {
    Link: ({
      href,
      children,
    }: {
      href?: unknown;
      children?: import("react").ReactNode;
    }) =>
      createElement(
        "a",
        { href: typeof href === "string" ? href : undefined },
        children,
      ),
    useLocalSearchParams: () => ({ locale: "en" }),
  };
});

vi.mock(
  "../../../apps/app/node_modules/react-native-safe-area-context",
  () => ({
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  }),
);

const { default: PlacesList } = await import("@/app/[locale]/places/index");

const t = createT("en");
const destination = loadFixture("cotijuba", "destination");
const places = loadFixture("cotijuba", "places");

/** The destination's other screens the list links, above the places (MVP M3). */
const WIDGET_LINKS = Object.keys(flagshipRegistry)
  .filter((id) => id !== "places" && new Set<string>(cotijuba.widgets).has(id))
  .map((id) => `/en/widgets/${id}`);
// The map of the places comes first, above the other widgets.
const MAP_LINK = "/en/widgets/places";
const placeLinks = places.map((place) => `/en/places/${place.slug}`);

function hrefs(container: HTMLElement): (string | null)[] {
  return [...container.querySelectorAll("a")].map((a) =>
    a.getAttribute("href"),
  );
}

const originalOnLine = Object.getOwnPropertyDescriptor(navigator, "onLine");

afterEach(() => {
  if (originalOnLine) {
    Object.defineProperty(navigator, "onLine", originalOnLine);
  } else {
    delete (navigator as { onLine?: boolean }).onLine;
  }
});

function goOffline(): void {
  Object.defineProperty(navigator, "onLine", {
    configurable: true,
    get: () => false,
  });
}

describe("legacy-66-offline-nav (#66: navigator.onLine blocks navigation)", () => {
  it("keeps the loaded Places list visible together with the offline hint", () => {
    goOffline();
    const handle = renderWithTheme(createElement(PlacesList));
    try {
      const status = handle.container.querySelector('[role="status"]');
      expect(status).not.toBeNull();
      expect(status?.textContent).toBe(t("common.offlineHint"));

      // Offline is a hint, never a gate (legacy #66): the real list still
      // renders its heading, count, the links to the other screens and one
      // link per place.
      const headings = [...handle.container.querySelectorAll("h1")];
      expect(headings).toHaveLength(1);
      expect(headings[0]?.textContent).toBe(
        t("places.listTitle", { destination: destination.name }),
      );
      expect(handle.container.textContent).toContain(
        t("places.count", { count: places.length }),
      );

      expect(hrefs(handle.container)).toEqual([
        MAP_LINK,
        ...WIDGET_LINKS,
        ...placeLinks,
        // The page's own closing link.
        "/en/privacy",
      ]);

      expect(handle.container.querySelector('[role="progressbar"]')).toBeNull();
      expect(handle.container.querySelector('[role="alert"]')).toBeNull();
    } finally {
      handle.unmount();
    }
  });

  it("shows the same content while online, with no offline hint", () => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      get: () => true,
    });
    const handle = renderWithTheme(createElement(PlacesList));
    try {
      const status = handle.container.querySelector('[role="status"]');
      expect(status?.textContent).toBe("");
      expect(handle.container.querySelectorAll("h1")).toHaveLength(1);
      expect(hrefs(handle.container)).toEqual([
        MAP_LINK,
        ...WIDGET_LINKS,
        ...placeLinks,
        // The page's own closing link.
        "/en/privacy",
      ]);
    } finally {
      handle.unmount();
    }
  });
});
