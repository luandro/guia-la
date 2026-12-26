// @vitest-environment happy-dom
import type { MapViewProps } from "@guia-la/map";
import { renderWithTheme } from "@guia-la/testing/render";
import { act } from "react";
import { Linking } from "react-native";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PlacesMap } from "./map";

/**
 * Failure class served: a map that hides a place, opens the wrong one, or
 * leaves a visitor with nothing when the browser cannot draw it.
 */
const view = vi.hoisted(() => ({ props: undefined as unknown }));
vi.mock("@guia-la/map/src/map", () => ({
  MapView: (props: unknown) => {
    view.props = props;
    return null;
  },
}));
const map = () => view.props as MapViewProps;

const places = [
  {
    slug: "praia-do-farol",
    name: "Praia do Farol",
    category: "Beach",
    location: { lat: -1.23, lng: -48.55 },
  },
  {
    slug: "casa-do-cais",
    name: "Casa do Cais",
    location: { lat: -1.26, lng: -48.54 },
  },
];
const area = {
  center: { lat: -1.25, lng: -48.55 },
  zoom: 12,
  bounds: { west: -48.6, south: -1.3, east: -48.5, north: -1.2 },
};

let screen: ReturnType<typeof renderWithTheme>;
afterEach(() => {
  screen.unmount();
  view.props = undefined;
});

async function open() {
  const onOpenPlace = vi.fn();
  screen = renderWithTheme(
    <PlacesMap
      {...area}
      places={places}
      t={(key) => key}
      onOpenPlace={onOpenPlace}
    />,
  );
  // The map library loads on its own after the screen is open.
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(view.props).toBeDefined();
  });
  return onOpenPlace;
}
const text = () => screen.container.textContent ?? "";
const press = (name: string) =>
  act(() =>
    screen.container
      .querySelector<HTMLElement>(`[aria-label="${name}"]`)!
      .click(),
  );

describe("PlacesMap", () => {
  it("puts every place on the map, by name", async () => {
    await open();
    expect(map().markers).toEqual([
      {
        id: "praia-do-farol",
        label: "Praia do Farol",
        position: places[0]!.location,
      },
      {
        id: "casa-do-cais",
        label: "Casa do Cais",
        position: places[1]!.location,
      },
    ]);
    expect(map().bounds).toEqual(area.bounds);
  });

  it("shows the place of the chosen pin and opens it", async () => {
    const onOpenPlace = await open();
    expect(text()).not.toContain("Praia do Farol");
    act(() => map().onMarkerPress?.("praia-do-farol"));
    expect(text()).toContain("Praia do Farol");
    expect(text()).toContain("Beach");
    expect(map().selectedId).toBe("praia-do-farol");
    press("widgets.places.open: Praia do Farol");
    expect(onOpenPlace).toHaveBeenCalledWith("praia-do-farol");
  });

  it("hands a place to the maps app only when asked", async () => {
    const openURL = vi
      .spyOn(Linking, "openURL")
      .mockResolvedValue(undefined as never);
    await open();
    act(() => map().onMarkerPress?.("casa-do-cais"));
    expect(openURL).not.toHaveBeenCalled();
    press("widgets.places.directions: Casa do Cais");
    expect(openURL.mock.calls[0]?.[0]).toContain("-1.26%2C-48.54");
  });

  it("says so when the background map is missing, and keeps the pins", async () => {
    await open();
    act(() => map().onTilesUnavailable?.());
    expect(text()).toContain("widgets.places.mapOffline");
    act(() => map().onMarkerPress?.("casa-do-cais"));
    expect(text()).toContain("Casa do Cais");
  });

  it("lists every place where no map can be drawn", async () => {
    const onOpenPlace = await open();
    act(() => map().onMapUnavailable?.());
    expect(text()).toContain("widgets.places.mapUnavailable");
    for (const { name } of places) expect(text()).toContain(name);
    press("widgets.places.open: Casa do Cais");
    expect(onOpenPlace).toHaveBeenCalledWith("casa-do-cais");
  });
});
