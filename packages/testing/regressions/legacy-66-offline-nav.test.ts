// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DestinationData } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";

import { isOnline } from "../../../apps/app/src/lib/net";
import {
  initialJourneyState,
  journeyReducer,
} from "../../../apps/app/src/state/journey";

/**
 * Trap `legacy-66-offline-nav` (legacy issue #66).
 *
 * Failure class: navigation is blocked on `navigator.onLine`, which reports
 * the device's link, not backend health. The honest behaviour is that offline
 * is a freshness hint: the bundled journey still loads, and the hint changes
 * without turning the screen into a gate.
 *
 * The trap flips the browser's `navigator.onLine` to false and asserts the
 * journey still reaches `loaded` while the hint is visible.
 */

const cotijuba: DestinationData = {
  destination: loadFixture("cotijuba", "destination"),
  categories: loadFixture("cotijuba", "categories"),
  places: loadFixture("cotijuba", "places"),
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("legacy-66-offline-nav (#66: navigator.onLine blocks navigation)", () => {
  it("offline is a hint, not a gate: the bundled journey still loads", () => {
    vi.stubGlobal("navigator", { onLine: false });
    expect(isOnline()).toBe(false);

    let state = initialJourneyState();
    state = journeyReducer(state, {
      type: "offlineChanged",
      offline: !isOnline(),
    });
    state = journeyReducer(state, { type: "loaded", data: cotijuba });

    expect(state.offline).toBe(true);
    expect(state.status).toBe("loaded");
    expect(state.data?.places).toHaveLength(7);
  });

  it("the offline hint toggles without changing a resolved state", () => {
    let state = initialJourneyState();
    state = journeyReducer(state, { type: "loaded", data: cotijuba });
    state = journeyReducer(state, { type: "offlineChanged", offline: true });
    expect(state.status).toBe("loaded");
    state = journeyReducer(state, { type: "offlineChanged", offline: false });
    expect(state.status).toBe("loaded");
  });

  it("isOnline reports the navigator flag without consulting backend health", () => {
    vi.stubGlobal("navigator", { onLine: true });
    expect(isOnline()).toBe(true);
    vi.stubGlobal("navigator", { onLine: false });
    expect(isOnline()).toBe(false);
  });
});
