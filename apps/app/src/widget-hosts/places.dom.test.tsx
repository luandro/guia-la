// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadDestination } from "@guia-la/fixtures/profile";
import { renderWithTheme } from "@guia-la/testing/render";

import { MAP_AREAS } from "@/data/map-area";
import { createT } from "@/i18n";

import PlacesHost, { type PlacesWidget } from "./places";

/**
 * The map screen's host. Failure class served: a map that misses a place the
 * list has, names it in the wrong language, or opens another place's page.
 */
const push = vi.hoisted(() => vi.fn());
vi.mock("expo-router", async () => {
  const react = await import("react");
  return {
    useRouter: () => ({ push }),
    Link: ({
      href,
      children,
    }: {
      href: string;
      children: ReactElement<object>;
    }) => react.cloneElement(children, { href } as object),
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
});
