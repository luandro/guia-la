// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

import { MapView } from "./map";
import { openFreeMapLiberty } from "./tile-sources";

it("tells a phone app once that it has no map yet", () => {
  const root = createRoot(document.createElement("div"));
  const onMapUnavailable = vi.fn();
  const draw = () =>
    act(() =>
      root.render(
        createElement(MapView, {
          mode: "interactive",
          center: { lat: 0, lng: 0 },
          zoom: 1,
          markers: [],
          tiles: openFreeMapLiberty,
          onMapUnavailable,
        }),
      ),
    );
  draw();
  draw();
  expect(onMapUnavailable).toHaveBeenCalledTimes(1);
  act(() => root.unmount());
});
