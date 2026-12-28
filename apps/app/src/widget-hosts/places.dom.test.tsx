// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadDestination } from "@guia-la/fixtures/profile";
import { renderWithTheme } from "@guia-la/testing/render";

import { MAP_AREAS } from "@/data/map-area";
import { createT } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";

import PlacesHost, { type PlacesWidget } from "./places";

/**
 * The map screen's host. Failure class served: a map that misses a place the
 * list has, names it in the wrong language, or opens another place's page.
 */
const push = vi.hoisted(() => vi.fn());
const address = vi.hoisted(() => ({ params: {} as Record<string, string> }));
vi.mock("expo-router", async () => {
  const react = await import("react");
  return {
    useRouter: () => ({ push, setParams: () => {} }),
    useLocalSearchParams: () => address.params,
    Link: ({
      href,
      children,
    }: {
      href: string;
      children: ReactElement<object>;
    }) => react.cloneElement(children, { href } as object),
  };
});
vi.mock("expo-image", async () => {
  const { createElement } = await import("react");
  return {
    Image: ({ alt }: { alt?: string }) => createElement("img", { alt }),
  };
});
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("expo-constants", () => ({
  default: {
    expoConfig: {
      extra: {
        appEnv: "development",
        appVariant: "cotijuba-web",
        destinationId: "cotijuba",
      },
    },
  },
}));

type MapProps = Parameters<
  Extract<PlacesWidget["PlacesMap"], (...args: never[]) => unknown>
>[0];
let props: MapProps | undefined;
// A stand-in on purpose: it records what the host hands over.
const widget: PlacesWidget = {
  PlacesMap: (given: MapProps) => {
    props = given;
    return null;
  },
};

const dataset = loadDestination("cotijuba");
if (!dataset.ok) throw new Error(dataset.error.message);
const { places } = dataset.value;

let screen: ReturnType<typeof renderWithTheme> | undefined;
afterEach(() => {
  screen?.unmount();
  props = undefined;
  push.mockClear();
  address.params = {};
});
const open = (locale: "en" | "nl") => {
  screen = renderWithTheme(
    <PlacesHost locale={locale} t={createT(locale)} widget={widget} />,
  );
};

describe("places host", () => {
  it("hands every place of the list to the map, where it is", () => {
    open("en");
    expect(props?.places.map(({ slug, location }) => [slug, location])).toEqual(
      places.map(({ slug, location }) => [slug, location]),
    );
  });

  it("shows places inside the area a visitor can reach", () => {
    open("en");
    const { west, south, east, north } = MAP_AREAS.cotijuba.bounds;
    for (const { slug, location } of props?.places ?? []) {
      expect(location.lng > west && location.lng < east, slug).toBe(true);
      expect(location.lat > south && location.lat < north, slug).toBe(true);
    }
  });

  it("names places in the route's language, or the original", () => {
    open("nl");
    const byName = Object.fromEntries(
      props?.places.map(({ slug, name }) => [slug, name]) ?? [],
    );
    expect(byName["praia-da-ponta-norte"]).toBe("Ponta Norte-strand");
    expect(byName["praia-do-vento-leste"]).toBe("Praia do Vento Leste");
    expect(props?.places[0]?.category).toBe("Strand");
  });

  it("opens the place's own page, in the same language", () => {
    open("nl");
    act(() => props?.onOpenPlace("sabor-da-mata"));
    expect(push).toHaveBeenCalledWith("/nl/places/sabor-da-mata");
  });

  it("shows the kind in its address, and takes it back to the list", () => {
    address.params = { kind: "stay" };
    open("en");
    expect(props?.places.map(({ slug }) => slug)).toEqual([
      "pousada-casa-do-cais",
    ]);
    const top = renderWithTheme(
      <LocaleProvider locale="en">{props?.header}</LocaleProvider>,
    );
    expect(
      top.container
        .querySelector('[data-testid="list-link"]')
        ?.getAttribute("href"),
    ).toBe("/en/places?kind=stay");
    top.unmount();
  });

  it("opens on the place that its page asked for, if there is one", () => {
    address.params = { place: "sabor-da-mata" };
    open("en");
    expect(props?.focus).toBe("sabor-da-mata");
    screen?.unmount();
    address.params = { place: "somewhere-else" };
    open("en");
    expect(props?.focus).toBeUndefined();
  });

  it("has the drawn island ready, with a dot for each place on it", () => {
    open("en");
    const still = renderWithTheme(
      <LocaleProvider locale="en">{props?.drawing}</LocaleProvider>,
    );
    const dots = [
      ...still.container.querySelectorAll('[data-testid^="dot-"]'),
    ].map((dot) => [dot.getAttribute("href"), dot.getAttribute("aria-label")]);
    expect(dots).toContainEqual([
      "/en/places/praia-da-ponta-norte",
      "Ponta Norte Beach",
    ]);
    const west = still.container.querySelector<HTMLElement>(
      '[data-testid="dot-praia-das-garcas"]',
    )!;
    // Half of its 32 px circle has room, also on a 320 px screen.
    expect(Number.parseFloat(west.style.left)).toBeGreaterThanOrEqual(5);
    // One of the seven lies in the water west of the drawing.
    expect(dots).toHaveLength(places.length - 1);
    expect(still.container.textContent).toContain("OpenStreetMap");
    still.unmount();
  });

  it("passes categoryId to the map for consistent kind icon and color", () => {
    open("en");
    const ids = new Set(
      props?.places.map((p) => (p as { categoryId?: string }).categoryId),
    );
    expect(ids.has("culture")).toBe(true);
    expect(ids.has("attraction")).toBe(true);
    expect(ids.has("service")).toBe(true);
  });
});
