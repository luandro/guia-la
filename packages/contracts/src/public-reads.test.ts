import { describe, expect, it } from "vitest";

import {
  destinationResponseSchema,
  placeListResponseSchema,
  placeResponseSchema,
  slugSchema,
} from "./index";

const meta = {
  destination: "cotijuba",
  locale: "en",
  fallback: false,
  generated_at: "2026-12-06T00:00:00.000Z",
  source: "d1",
  valid_until: null,
  cache: "public-short",
};
const field = {
  value: "x",
  locale: "en",
  fallback: false,
  machineTranslated: false,
};
const place = {
  id: "p1",
  slug: "praia",
  category_id: "beach",
  location: { lat: 1, lng: 2 },
  name: field,
  summary: field,
  source: "synthetic",
  source_url: "https://example.org/x",
  checked_at: "2026-11-01T00:00:00.000Z",
  license: "CC-BY-4.0",
};

describe("public read contracts", () => {
  it("slugSchema is the shared kebab-case validator", () => {
    expect(typeof slugSchema?.safeParse).toBe("function");
    expect(slugSchema.safeParse("a-b").success).toBe(true);
    for (const bad of ["A", "a_b", "-a", "", "a".repeat(101)]) {
      expect(slugSchema.safeParse(bad).success, bad).toBe(false);
    }
  });

  it("accepts a place, rejects extras and an unknown locale", () => {
    expect(placeResponseSchema.safeParse({ data: place, meta }).success).toBe(
      true,
    );
    expect(
      placeResponseSchema.safeParse({ data: { ...place, extra: 1 }, meta })
        .success,
    ).toBe(false);
    expect(
      placeResponseSchema.safeParse({
        data: { ...place, name: { ...field, locale: "xx" } },
        meta,
      }).success,
    ).toBe(false);
    expect(
      placeListResponseSchema.safeParse({ data: [place], meta }).success,
    ).toBe(true);
  });

  it("accepts a destination and rejects a missing time zone", () => {
    const d = {
      slug: "cotijuba",
      name: "n",
      default_locale: "en",
      locales: ["en"],
      timezone: "America/Belem",
      flags: {},
    };
    expect(destinationResponseSchema.safeParse({ data: d, meta }).success).toBe(
      true,
    );
    const rest: Record<string, unknown> = { ...d };
    delete rest.timezone;
    expect(
      destinationResponseSchema.safeParse({ data: rest, meta }).success,
    ).toBe(false);
  });
});
