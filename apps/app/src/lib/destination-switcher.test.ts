// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from "vitest";

import { destinationForVariant } from "../config/env";
import {
  DESTINATION_STORAGE_KEY,
  destinationTheme,
  initialDestination,
  saveDestination,
  selectDestinationWidgets,
} from "./destination-switcher";

// Mirror the flagship union while keeping the test independent of which
// profile was last composed.
const registry = {
  guides: { manifest: { id: "guides" } },
  "local-services": { manifest: { id: "local-services" } },
  places: { manifest: { id: "places" } },
  tides: { manifest: { id: "tides" } },
  trails: { manifest: { id: "trails" } },
  transport: { manifest: { id: "transport" } },
};

describe("flagship destination switcher", () => {
  beforeEach(() => localStorage.clear());

  it("selects only Serra widgets from the flagship union", () => {
    expect(selectDestinationWidgets("serra", registry)).toEqual({
      guides: registry.guides,
      places: registry.places,
      trails: registry.trails,
    });
  });

  it("selects the Serra theme preset", () => {
    expect(destinationTheme("serra")).toBe("serra");
  });

  it("reads a saved Serra choice on fresh initialization", () => {
    saveDestination(localStorage, "serra");

    expect(initialDestination(localStorage, "")).toBe("serra");
  });

  it("uses ?d=serra over a stored Cotijuba choice", () => {
    localStorage.setItem(DESTINATION_STORAGE_KEY, "cotijuba");

    expect(initialDestination(localStorage, "?d=serra")).toBe("serra");
  });

  it.each([null, "unknown-destination"])(
    "uses the flagship default when the stored value is %s",
    (stored) => {
      if (stored !== null) {
        localStorage.setItem(DESTINATION_STORAGE_KEY, stored);
      }

      expect(initialDestination(localStorage, "")).toBe(
        destinationForVariant("flagship"),
      );
    },
  );
});
