import { describe, expect, it } from "vitest";

import type { Place } from "./domain.js";
import { resolveContent, resolveNote } from "./content.js";
import {
  parseStoredPlaceDetails,
  placeDetailsSchema,
} from "./place-details.js";

const place: Place = {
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
    en: {
      name: "Ponta Norte Beach",
      summary: "Quiet beach on the island's northern tip.",
      machineTranslated: true,
    },
  },
};

describe("resolveContent", () => {
  it("returns the exact locale when present, not marked as fallback", () => {
    expect(resolveContent(place, "en", "pt-BR")).toEqual({
      name: "Ponta Norte Beach",
      summary: "Quiet beach on the island's northern tip.",
      locale: "en",
      isFallback: false,
      machineTranslated: true,
    });
  });

  it("falls back to the default locale and marks it", () => {
    expect(resolveContent(place, "de", "pt-BR")).toEqual({
      name: "Praia da Ponta Norte",
      summary: "Praia calma na ponta norte da ilha.",
      locale: "pt-BR",
      isFallback: true,
      machineTranslated: false,
    });
  });

  it("keeps machineTranslated true through a fallback", () => {
    const onlyMachineTranslated: Place = {
      ...place,
      content: {
        "pt-BR": {
          name: "Praia X",
          summary: "Resumo",
          machineTranslated: true,
        },
      },
    };
    const resolved = resolveContent(onlyMachineTranslated, "fr", "pt-BR");
    expect(resolved.isFallback).toBe(true);
    expect(resolved.machineTranslated).toBe(true);
  });

  it("throws a named error when neither locale nor default exist (loader-prevented)", () => {
    const broken: Place = { ...place, content: {} };
    expect(() => resolveContent(broken, "de", "pt-BR")).toThrow(
      /fx-cotijuba-001.*pt-BR/,
    );
  });
});

describe("resolveNote", () => {
  it("returns null when the note is absent or has neither locale nor default", () => {
    expect(resolveNote(undefined, "en", "pt-BR")).toBeNull();
    expect(resolveNote({ es: "Solo español." }, "en", "pt-BR")).toBeNull();
  });

  it("returns the exact locale without fallback when present", () => {
    expect(
      resolveNote(
        { "pt-BR": "Caminhe 10 min.", en: "Walk 10 min." },
        "en",
        "pt-BR",
      ),
    ).toEqual({ text: "Walk 10 min.", locale: "en", isFallback: false });
  });

  it("falls back to the default locale and marks it", () => {
    expect(resolveNote({ "pt-BR": "Leve água." }, "en", "pt-BR")).toEqual({
      text: "Leve água.",
      locale: "pt-BR",
      isFallback: true,
    });
  });
});

describe("parseStoredPlaceDetails", () => {
  it("keeps strict schema rejecting unknown offers, keys and locales", () => {
    expect(
      placeDetailsSchema.safeParse({
        offers: ["toilets", "cash"],
        extra: true,
      }).success,
    ).toBe(false);
  });

  it("strips unknown or duplicate values while keeping valid details", () => {
    expect(
      parseStoredPlaceDetails({
        offers: ["toilets", "future_offer", "toilets", "pix"],
        futureKey: { v: 1 },
        howToGetThere: { en: "  Walk here. ", ja: "未来", fr: "   " },
        tips: { en: "Bring water." },
      }),
    ).toEqual({
      details: {
        offers: ["toilets", "pix"],
        howToGetThere: { en: "Walk here." },
        tips: { en: "Bring water." },
      },
      stripped: true,
    });
  });

  it("returns clean empty details for malformed stored values", () => {
    expect(parseStoredPlaceDetails("bad")).toEqual({
      details: {},
      stripped: true,
    });
    expect(
      parseStoredPlaceDetails({ offers: "nope", howToGetThere: 42, tips: {} }),
    ).toEqual({
      details: {},
      stripped: true,
    });
  });

  it("marks valid details as not stripped", () => {
    expect(
      parseStoredPlaceDetails({
        offers: ["shade", "pix"],
        tips: { "pt-BR": "Leve água." },
      }),
    ).toEqual({
      details: {
        offers: ["shade", "pix"],
        tips: { "pt-BR": "Leve água." },
      },
      stripped: false,
    });
  });
});
