import { describe, expect, it } from "vitest";

import { destinations } from "./destinations.js";
import {
  DEFAULT_DESTINATION_ID,
  DESTINATION_IDS,
  appVariantSchema,
  destinationForVariant,
  destinationIdSchema,
  type DestinationKey,
} from "./identity.js";

function rawDestination(id: DestinationKey) {
  const definition = destinations[id];
  return {
    destination: {
      id: definition.id,
      name: definition.name,
      defaultLocale: definition.defaultLocale,
      timeZone: definition.timeZone,
      locales: [definition.defaultLocale],
      source: "synthetic",
    },
    categories: [],
    places: [],
  };
}

describe("destination registry", () => {
  it("owns unique ids, non-empty metadata, and the default destination", () => {
    expect(Object.keys(destinations)).toEqual(DESTINATION_IDS);
    expect(new Set(DESTINATION_IDS).size).toBe(DESTINATION_IDS.length);
    for (const id of DESTINATION_IDS) {
      expect(destinations[id].id).toBe(id);
      expect(destinations[id].name.trim()).not.toHaveLength(0);
      expect(destinations[id].defaultLocale.trim()).not.toHaveLength(0);
    }
    expect(DEFAULT_DESTINATION_ID).toBe(DESTINATION_IDS[0]);
    expect(DEFAULT_DESTINATION_ID).toBe("cotijuba");
  });

  it("derives schemas and app variants from the same identity list", () => {
    expect(destinationIdSchema.options).toEqual(DESTINATION_IDS);
    expect(appVariantSchema.options).toEqual([
      "flagship",
      ...DESTINATION_IDS.map((id) => `${id}-web`),
    ]);
    expect(destinationForVariant("flagship")).toBe(DEFAULT_DESTINATION_ID);
    for (const id of DESTINATION_IDS) {
      expect(destinationForVariant(`${id}-web`)).toBe(id);
    }
  });

  it.each(DESTINATION_IDS)(
    "%s has a fixture loader bound to its identity",
    (id) => {
      const result = destinations[id].fixtureLoader.loadDestination(
        rawDestination(id),
      );
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.destination).toMatchObject({
          id: destinations[id].id,
          name: destinations[id].name,
          defaultLocale: destinations[id].defaultLocale,
        });
      }
    },
  );

  it("rejects a fixture whose only difference is the time zone", () => {
    const raw = rawDestination("cotijuba");
    const result = destinations.cotijuba.fixtureLoader.loadDestination({
      ...raw,
      destination: { ...raw.destination, timeZone: "America/Sao_Paulo" },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toMatch(/America\/Sao_Paulo/);
      expect(result.error.message).toMatch(/America\/Belem/);
    }
  });

  it("rejects another destination's fixture identity", () => {
    const result = destinations.cotijuba.fixtureLoader.loadDestination(
      rawDestination("serra"),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).toMatch(/cotijuba/i);
      expect(result.error.message).toMatch(/serra/i);
    }
  });
});
