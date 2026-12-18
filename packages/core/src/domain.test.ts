import { describe, expect, it } from "vitest";

import {
  categorySchema,
  destinationSchema,
  placeSchema,
  UI_LOCALES,
} from "./domain.js";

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

describe("categorySchema.label", () => {
  const validLabels: Record<string, string> = Object.fromEntries(
    UI_LOCALES.map((locale) => [locale, `${locale} beach`]),
  );
  const validCategory = { id: "beach", label: validLabels };

  it("requires exactly one nonempty category label per UI locale", () => {
    const parsed = categorySchema.safeParse(validCategory);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.label).toEqual(validLabels);
    }

    for (const locale of UI_LOCALES) {
      const missing = { ...validLabels };
      delete missing[locale];
      expect(
        categorySchema.safeParse({ ...validCategory, label: missing }).success,
      ).toBe(false);

      const empty = { ...validLabels, [locale]: "" };
      expect(
        categorySchema.safeParse({ ...validCategory, label: empty }).success,
      ).toBe(false);
    }

    // Unknown keys are not a supported locale: they must be rejected, not
    // silently stripped.
    expect(
      categorySchema.safeParse({
        ...validCategory,
        label: { ...validLabels, zz: "unsupported" },
      }).success,
    ).toBe(false);
  });
});

describe("destinationSchema.locales", () => {
  // Synthetic destination, not fixture content: only the locale rule is under
  // test here.
  const destination = {
    id: "cotijuba",
    name: "Cotijuba",
    defaultLocale: "pt-BR",
    timeZone: "America/Belem",
    locales: ["pt-BR"],
    source: "synthetic",
  };

  it("allows one supported destination content locale but not zero or unknown", () => {
    expect(destinationSchema.safeParse(destination).success).toBe(true);
    expect(
      destinationSchema.safeParse({ ...destination, locales: [] }).success,
    ).toBe(false);
    expect(
      destinationSchema.safeParse({ ...destination, locales: ["zz"] }).success,
    ).toBe(false);
  });
});
