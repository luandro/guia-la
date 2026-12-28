import { describe, expect, it } from "vitest";

import { CATEGORY_IDS, destinationSchema, placeSchema } from "./domain.js";
import { PLACE_OFFERS } from "./place-details.js";

/** A minimal valid place; each test mutates one field. */
const validPlace = {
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

describe("placeSchema.verifiedAt", () => {
  it("accepts a real calendar date", () => {
    expect(placeSchema.safeParse(validPlace).success).toBe(true);
  });

  it("accepts a valid leap-day date", () => {
    const result = placeSchema.safeParse({
      ...validPlace,
      verifiedAt: "2028-02-29",
    });
    expect(result.success).toBe(true);
  });

  it("rejects 2026-02-31 (impossible date, regex-shaped)", () => {
    // The regex ^\d{4}-\d{2}-\d{2}$ passes this; only a calendar round-trip
    // catches it. The detail page renders new Date(y, m-1, d), which would
    // silently roll it forward to March 3.
    const result = placeSchema.safeParse({
      ...validPlace,
      verifiedAt: "2026-02-31",
    });
    expect(result.success).toBe(false);
  });

  it("rejects a leap day in a non-leap year", () => {
    const result = placeSchema.safeParse({
      ...validPlace,
      verifiedAt: "2027-02-29",
    });
    expect(result.success).toBe(false);
  });

  it("rejects month 13 and day 32", () => {
    expect(
      placeSchema.safeParse({ ...validPlace, verifiedAt: "2026-13-01" })
        .success,
    ).toBe(false);
    expect(
      placeSchema.safeParse({ ...validPlace, verifiedAt: "2026-12-32" })
        .success,
    ).toBe(false);
  });

  it("still rejects non-shaped strings", () => {
    expect(
      placeSchema.safeParse({ ...validPlace, verifiedAt: "2026-2-3" }).success,
    ).toBe(false);
    expect(
      placeSchema.safeParse({ ...validPlace, verifiedAt: "26-02-03" }).success,
    ).toBe(false);
  });
});

describe("placeSchema, checked places", () => {
  const checked = {
    ...validPlace,
    id: "cotijuba-praia-da-ponta-norte",
    source: "Associação de moradores",
    sourceUrl: "https://example.org/praias",
    license: "Used with permission",
  };
  const photo = {
    file: "ponta-norte.jpg",
    width: 1600,
    height: 1200,
    alt: { "pt-BR": "A praia na maré baixa" },
    credit: "Nome de exemplo",
    license: "Used with permission",
    checkedAt: "2026-12-20",
  };
  const ok = (place: unknown) => placeSchema.safeParse(place).success;

  it("accepts a real source with its link and terms", () => {
    expect(ok(checked)).toBe(true);
  });

  it("refuses a real source without its link or terms", () => {
    expect(ok({ ...checked, sourceUrl: undefined })).toBe(false);
    expect(ok({ ...checked, license: undefined })).toBe(false);
  });

  it("keeps fixture ids and the synthetic source together", () => {
    expect(ok({ ...checked, id: validPlace.id })).toBe(false);
    expect(ok({ ...validPlace, id: checked.id })).toBe(false);
  });

  it("accepts up to two photos, each a plain file name with its credit", () => {
    expect(ok({ ...checked, photos: [photo] })).toBe(true);
    expect(ok({ ...checked, photos: [photo, photo, photo] })).toBe(false);
    for (const change of [
      { file: "../secret.jpg" },
      { file: "photo.svg" },
      { credit: "" },
      { alt: {} },
      { width: 0 },
    ]) {
      expect(ok({ ...checked, photos: [{ ...photo, ...change }] })).toBe(false);
    }
  });
});

/** A minimal valid destination; each test mutates one field. */
const validDestination = {
  id: "cotijuba",
  name: "Cotijuba",
  defaultLocale: "pt-BR",
  timeZone: "America/Belem",
  locales: ["pt-BR", "en"],
  source: "synthetic",
};

describe("destinationSchema.locales", () => {
  it("rejects defaultLocale missing from locales with an issue on defaultLocale", () => {
    const result = destinationSchema.safeParse({
      ...validDestination,
      defaultLocale: "pt-BR",
      locales: ["en"],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.path)).toEqual([
        ["defaultLocale"],
      ]);
    }
  });

  it("rejects duplicate entries in locales with an issue on locales", () => {
    const result = destinationSchema.safeParse({
      ...validDestination,
      defaultLocale: "pt-BR",
      locales: ["pt-BR", "pt-BR"],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map((issue) => issue.path)).toEqual([
        ["locales"],
      ]);
    }
  });

  it("accepts a single-locale destination listing only its defaultLocale", () => {
    const result = destinationSchema.safeParse({
      ...validDestination,
      defaultLocale: "pt-BR",
      locales: ["pt-BR"],
    });
    expect(result.success).toBe(true);
  });
});

describe("CATEGORY_IDS and PLACE_OFFERS", () => {
  it("includes culture, attraction and service as place kinds", () => {
    expect(CATEGORY_IDS).toEqual([
      "beach",
      "restaurant",
      "stay",
      "waterfall",
      "trail",
      "culture",
      "attraction",
      "service",
    ]);
  });

  it("defines the fixed list of place offer ids", () => {
    expect(PLACE_OFFERS).toEqual([
      "food",
      "drinks",
      "toilets",
      "shower",
      "shade",
      "parking",
      "stay",
      "wheelchair",
      "card",
      "pix",
    ]);
  });
});
