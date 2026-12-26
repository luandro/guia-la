// @vitest-environment happy-dom
import { renderWithTheme } from "@guia-la/testing/render";
import { act } from "react";
import { expect, it, vi } from "vitest";

import { PlacesMap } from "./map";

/**
 * Failure class served: on a weak signal the map's own code doesn't arrive,
 * and the whole screen goes blank with it.
 */
vi.mock("@guia-la/map/src/map", () => {
  throw new Error("the signal dropped");
});

it("lists the places when the map's code can't be loaded", async () => {
  const screen = renderWithTheme(
    <PlacesMap
      center={{ lat: -1.25, lng: -48.55 }}
      zoom={12}
      bounds={{ west: -48.6, south: -1.3, east: -48.5, north: -1.2 }}
      places={[
        {
          slug: "praia-do-farol",
          name: "Praia do Farol",
          location: { lat: -1.23, lng: -48.55 },
        },
      ]}
      t={(key) => key}
      onOpenPlace={vi.fn()}
    />,
  );
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(screen.container.textContent).toContain("Praia do Farol");
  });
  expect(screen.container.textContent).toContain("mapUnavailable");
  screen.unmount();
});
