import { DESTINATION_IDS } from "@guia-la/core/identity";
import { describe, expect, it } from "vitest";

import { PROFILE_BY_DESTINATION, loadDestination } from "./loader.js";
import { parseDestinationDataset } from "./parse.js";

const cotijubaPlace = {
  id: "fx-cotijuba-001",
  slug: "praia-da-ponta-norte",
  category: "beach",
  location: { lat: -1.238, lng: -48.562 },
  source: "synthetic",
  verifiedAt: "2026-11-22",
  content: {
    "pt-BR": {
      name: "Praia da Ponta Norte",
      summary: "Praia calma na ponta norte da ilha.",
      machineTranslated: false,
    },
  },
};

const cotijubaDataset = {
  destination: {
    id: "cotijuba",
    name: "Cotijuba",
    defaultLocale: "pt-BR",
    timeZone: "America/Belem",
    locales: ["pt-BR", "en", "es", "fr", "nl", "de"],
    source: "synthetic",
  },
  categories: [
    {
      id: "beach",
      label: {
        "pt-BR": "Praia",
        en: "Beach",
        es: "Playa",
        fr: "Plage",
        nl: "Strand",
        de: "Strand",
      },
    },
  ],
  places: [cotijubaPlace],
};

describe("loadDestination", () => {
  it.each(DESTINATION_IDS)(
    "has an exhaustive, working profile for registry id %s",
    (id) => {
      expect(PROFILE_BY_DESTINATION[id].destinationId).toBe(id);
      expect(loadDestination(id).ok).toBe(true);
    },
  );

  it("loads and validates the cotijuba fixture set", () => {
    const result = loadDestination("cotijuba");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.destination.id).toBe("cotijuba");
    expect(result.value.destination.defaultLocale).toBe("pt-BR");
    expect(result.value.places).toHaveLength(10);
    expect(result.value.categories.length).toBeGreaterThan(0);
  });

  it("carries an IANA time zone per destination", () => {
    const zone = (id: "cotijuba" | "serra") => {
      const r = loadDestination(id);
      if (!r.ok) throw new Error(r.error.message);
      return r.value.destination.timeZone;
    };
    expect(zone("cotijuba")).toBe("America/Belem");
    expect(zone("serra")).toBe("America/Sao_Paulo");
  });

  it("loads and validates the serra fixture set", () => {
    const result = loadDestination("serra");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.destination.id).toBe("serra");
    expect(result.value.places).toHaveLength(5);
  });

  it.each(["atlantis", "__proto__", "constructor"])(
    "errors (never throws) on unknown destination id %s",
    (id) => {
      const result = loadDestination(id);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error.message).toContain(id);
    },
  );
});

describe("parseDestinationDataset (malformed data never throws)", () => {
  it("accepts a well-formed dataset", () => {
    const result = parseDestinationDataset(cotijubaDataset);
    expect(result.ok).toBe(true);
  });

  it("rejects a place with an invalid slug, naming the place", () => {
    const result = parseDestinationDataset({
      ...cotijubaDataset,
      places: [{ ...cotijubaPlace, slug: "Not A Slug" }],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toMatch(/slug/i);
  });

  it("rejects a place missing the default-locale content", () => {
    const result = parseDestinationDataset({
      ...cotijubaDataset,
      places: [
        { ...cotijubaPlace, content: { en: cotijubaPlace.content["pt-BR"] } },
      ],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toMatch(/pt-BR/);
  });

  it("rejects a place whose category is not in categories.json", () => {
    const result = parseDestinationDataset({
      ...cotijubaDataset,
      places: [{ ...cotijubaPlace, category: "waterfall" }],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toMatch(/waterfall/);
  });

  it("rejects duplicate slugs within one destination", () => {
    const result = parseDestinationDataset({
      ...cotijubaDataset,
      places: [cotijubaPlace, { ...cotijubaPlace, id: "fx-cotijuba-002" }],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toMatch(/praia-da-ponta-norte/);
  });

  it("rejects duplicate place ids within one destination (React keys collide)", () => {
    const result = parseDestinationDataset({
      ...cotijubaDataset,
      places: [
        cotijubaPlace,
        {
          ...cotijubaPlace,
          slug: "segunda-praia",
          content: {
            "pt-BR": {
              name: "Segunda Praia",
              summary: "Outra praia.",
              machineTranslated: false,
            },
          },
        },
      ],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toMatch(
      /duplicate place id "fx-cotijuba-001"/,
    );
  });

  it("rejects duplicate category ids within one destination", () => {
    const result = parseDestinationDataset({
      ...cotijubaDataset,
      categories: [
        ...cotijubaDataset.categories,
        {
          id: "beach",
          label: {
            "pt-BR": "Orla",
            en: "Shore",
            es: "Orilla",
            fr: "Rivage",
            nl: "Kust",
            de: "Ufer",
          },
        },
      ],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toContain(
      'duplicate category id "beach" in destination cotijuba',
    );
  });

  it("never mixes made-up and checked places in one destination", () => {
    const checked = {
      ...cotijubaPlace,
      id: "cotijuba-outra-praia",
      slug: "outra-praia",
      source: "Associação de moradores",
      sourceUrl: "https://example.org/praias",
      license: "Used with permission",
    };
    const destination = { ...cotijubaDataset.destination, source: "checked" };
    const load = (dataset: object) =>
      parseDestinationDataset({ ...cotijubaDataset, ...dataset });
    expect(load({ destination, places: [checked] }).ok).toBe(true);
    const mixed = load({ destination, places: [checked, cotijubaPlace] });
    expect(mixed.ok ? "" : mixed.error.message).toMatch(/fx-cotijuba-001/);
    expect(load({ places: [checked] }).ok).toBe(false);
  });

  it("rejects an out-of-range coordinate", () => {
    const result = parseDestinationDataset({
      ...cotijubaDataset,
      places: [{ ...cotijubaPlace, location: { lat: 120, lng: -48.562 } }],
    });
    expect(result.ok).toBe(false);
  });

  it("rejects a destination file with a wrong-typed field", () => {
    const result = parseDestinationDataset({
      ...cotijubaDataset,
      destination: { ...cotijubaDataset.destination, name: 42 },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.message).toMatch(/cotijuba/);
  });
});
