// @vitest-environment happy-dom
import { act, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DestinationData, Locale, Result } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";
import { addWidgetCopy, flagshipRegistry } from "@guia-la/testing/widgets";

import { catalogs, createT, LOCALES } from "@/i18n";
import { selectDestinationWidgets } from "@/lib/destination-switcher";

/**
 * Places list widget navigation (M3b): the list links every other visible
 * widget for the route locale. Failure class served: a language journey that
 * dead-ends on the places list, a link to the page itself, a flag-hidden
 * widget still offered, a raw catalog key as the label, or links missing
 * from the anchor tree the static export renders.
 */

const harness = vi.hoisted(() => ({
  locale: "en" as Locale,
  flags: {} as Record<string, boolean>,
  result: undefined as unknown,
  getFlags: vi.fn(),
}));

vi.mock("@/data/destination", () => ({
  getJourneyDataset: () => harness.result,
}));

vi.mock("@/lib/net", () => ({
  isOnline: () => true,
  subscribeOnline: () => () => {},
}));

vi.mock("@/data/flag-fixture", () => ({
  fixtureFlagProvider: {
    getFlags: (...args: unknown[]) => harness.getFlags(...args),
  },
}));

// Every destination's widgets, whatever profile was composed last.
vi.mock("@/generated/registry", async () => ({
  registry: (await import("@guia-la/testing/widgets")).flagshipRegistry,
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

// Real Link renders an anchor through the Pressable child on web; keep that
// shape (href on the child) without loading expo-router's navigator.
vi.mock("expo-router", async () => {
  const react = await import("react");
  return {
    Link: ({
      href,
      asChild,
      children,
    }: {
      href?: unknown;
      asChild?: boolean;
      children?: ReactNode;
    }) =>
      asChild && react.isValidElement(children)
        ? react.cloneElement(
            children as ReactElement<Record<string, unknown>>,
            { href: typeof href === "string" ? href : undefined },
          )
        : react.createElement(
            "a",
            { href: typeof href === "string" ? href : undefined },
            children,
          ),
    useLocalSearchParams: () => ({ locale: harness.locale }),
  };
});

const { default: PlacesList } = await import("@/app/[locale]/places/index");

addWidgetCopy(catalogs);

const destination = loadFixture("cotijuba", "destination");
const categories = loadFixture("cotijuba", "categories");
const places = loadFixture("cotijuba", "places");
const filled: DestinationData = { destination, categories, places };
const filledResult: Result<DestinationData> = { ok: true, value: filled };
const emptyResult: Result<DestinationData> = {
  ok: true,
  value: { ...filled, places: [] },
};

async function settle(): Promise<void> {
  for (let tick = 0; tick < 5; tick += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function renderPlaces(locale: Locale = "en") {
  harness.locale = locale;
  const handle = renderWithTheme(<PlacesList />);
  await settle();
  return handle;
}

function widgetLinks(container: HTMLElement): Element[] {
  return [...container.querySelectorAll('a[data-testid^="widget-link-"]')];
}

function visibleWidgetIds(hidden: string[] = []): string[] {
  return Object.keys(
    selectDestinationWidgets("cotijuba", flagshipRegistry),
  ).filter((id) => id !== "places" && !hidden.includes(id));
}

beforeEach(() => {
  harness.locale = "en";
  harness.flags = {};
  harness.result = filledResult;
  harness.getFlags.mockReset();
  harness.getFlags.mockImplementation(async () => harness.flags);
});

describe("places list widget navigation", () => {
  it.each(LOCALES)(
    "%s links every visible widget in registry order, with locale hrefs, labels and testIDs",
    async (locale) => {
      const handle = await renderPlaces(locale);
      try {
        const ids = visibleWidgetIds();
        const links = widgetLinks(handle.container);
        const t = createT(locale);

        expect(links.map((link) => link.getAttribute("href"))).toEqual(
          ids.map((id) => `/${locale}/widgets/${id}`),
        );
        expect(links.map((link) => link.getAttribute("data-testid"))).toEqual(
          ids.map((id) => `widget-link-${id}`),
        );
        expect(links.map((link) => link.textContent)).toEqual(
          ids.map((id) => t(`widgets.${id}.title`)),
        );
      } finally {
        handle.unmount();
      }
    },
  );

  it("links the places widget once, as the map", async () => {
    const handle = await renderPlaces("en");
    try {
      const ids = widgetLinks(handle.container).map((link) =>
        link.getAttribute("data-testid"),
      );
      expect(ids).not.toContain("widget-link-places");
      const links = handle.container.querySelectorAll(
        'a[href="/en/widgets/places"]',
      );
      expect(links).toHaveLength(1);
      expect(links[0]?.textContent).toBe(
        createT("en")("widgets.places.mapTitle"),
      );
    } finally {
      handle.unmount();
    }
  });

  it("leaves a widget hidden by its flag out of the links", async () => {
    harness.flags = { transport: false };
    const handle = await renderPlaces("en");
    try {
      const links = widgetLinks(handle.container);
      expect(links.map((link) => link.getAttribute("href"))).toEqual(
        visibleWidgetIds(["transport"]).map((id) => `/en/widgets/${id}`),
      );
      expect(
        handle.container.querySelector('[data-testid="widget-link-transport"]'),
      ).toBeNull();
    } finally {
      handle.unmount();
    }
  });

  it("renders the widget block between the count and the first place row", async () => {
    const handle = await renderPlaces("en");
    try {
      const anchors = [...handle.container.querySelectorAll("a")];
      const firstPlace = anchors.findIndex(
        (link) => link.getAttribute("href") === `/en/places/${places[0]?.slug}`,
      );
      const lastWidget = anchors.findLastIndex((link) =>
        link.getAttribute("data-testid")?.startsWith("widget-link-"),
      );
      expect(lastWidget).toBeGreaterThanOrEqual(0);
      expect(lastWidget).toBeLessThan(firstPlace);
    } finally {
      handle.unmount();
    }
  });

  it("links only the map of a destination that has no other screen connected", async () => {
    // Serra's trails and guides are still placeholders with no way back.
    harness.result = {
      ok: true,
      value: {
        destination: loadFixture("serra", "destination"),
        categories: loadFixture("serra", "categories"),
        places: loadFixture("serra", "places"),
      },
    };
    const handle = await renderPlaces("en");
    try {
      expect(
        [...handle.container.querySelectorAll("a")].map((link) =>
          link.getAttribute("href"),
        ),
      ).toEqual([
        "/en/widgets/places",
        ...loadFixture("serra", "places").map(
          (place) => `/en/places/${place.slug}`,
        ),
        "/en/privacy",
      ]);
    } finally {
      handle.unmount();
    }
  });

  it("does not render widget links in the empty state", async () => {
    harness.result = emptyResult;
    const handle = await renderPlaces("en");
    try {
      expect(widgetLinks(handle.container)).toHaveLength(0);
    } finally {
      handle.unmount();
    }
  });
});
