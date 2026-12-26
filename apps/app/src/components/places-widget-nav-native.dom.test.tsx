// @vitest-environment happy-dom
import { act, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DestinationData, Locale, Result } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";

/**
 * Places list widget navigation on native (M3b): the flagship registry holds
 * every destination's widgets together, so the native list must still offer
 * only its own destination's widgets. Failure class served: a Cotijuba
 * visitor on Android or iPhone sees Serra widget links with no app screen
 * behind them.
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

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

// The ids the flagship profile composes, whatever profile was composed last.
// Navigation reads only the id and the manifest routes of a widget; the list
// also shows the places widget's own save button, which phone apps leave out.
vi.mock("@/generated/registry", () => ({
  registry: Object.fromEntries(
    ["guides", "local-services", "places", "tides", "trails", "transport"].map(
      (id) => [id, { manifest: { routes: [] }, SaveOffline: () => null }],
    ),
  ),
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
const { Platform } = await import("react-native");

const destination = loadFixture("cotijuba", "destination");
const categories = loadFixture("cotijuba", "categories");
const places = loadFixture("cotijuba", "places");
const filled: DestinationData = { destination, categories, places };
const filledResult: Result<DestinationData> = { ok: true, value: filled };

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

beforeEach(() => {
  harness.locale = "en";
  harness.flags = {};
  harness.result = filledResult;
  harness.getFlags.mockReset();
  harness.getFlags.mockImplementation(async () => harness.flags);
});

describe("places list widget navigation on native", () => {
  it("links only the destination's own widgets from the flagship registry", async () => {
    const originalOS = Platform.OS;
    (Platform as { OS: string }).OS = "android";
    try {
      const handle = await renderPlaces("en");
      try {
        const links = widgetLinks(handle.container);
        expect(links.map((link) => link.getAttribute("href"))).toEqual([
          "/en/widgets/local-services",
          "/en/widgets/tides",
          "/en/widgets/transport",
        ]);
        expect(links.map((link) => link.getAttribute("data-testid"))).toEqual([
          "widget-link-local-services",
          "widget-link-tides",
          "widget-link-transport",
        ]);
      } finally {
        handle.unmount();
      }
    } finally {
      (Platform as { OS: string }).OS = originalOS;
    }
  });
});
