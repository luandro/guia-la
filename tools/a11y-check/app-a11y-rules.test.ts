import { describe, expect, it } from "vitest";
import { LOCALES } from "../../apps/app/src/i18n/index.js";
import {
  EXPECTED_LOCALES,
  missingLocalePages,
  isPlaceHref,
  placeLinkCountValid,
  nameContainsTitle,
  compareSlugs,
} from "./app-a11y-rules.mjs";

describe("app accessibility rules", () => {
  it("detects a duplicate standing in for an exported place", () => {
    expect(compareSlugs(["beach", "beach"], ["beach", "forest"])).toEqual({
      missing: ["forest"],
      extra: [],
      duplicates: ["beach"],
    });
  });
  it("reports a missing slug", () => {
    expect(compareSlugs(["beach"], ["beach", "forest"])).toEqual({
      missing: ["forest"],
      extra: [],
      duplicates: [],
    });
  });
  it("reports an extra slug", () => {
    expect(compareSlugs(["beach", "forest"], ["beach"])).toEqual({
      missing: [],
      extra: ["forest"],
      duplicates: [],
    });
  });
  it("pins expected locales to the app", () => {
    expect(EXPECTED_LOCALES).toEqual([...LOCALES]);
  });
  it("reports a missing locale page", () => {
    expect(missingLocalePages(["en", "fr"], ["en"])).toEqual(["fr"]);
  });
  it("rejects zero place links", () => {
    expect(placeLinkCountValid(0, 2)).toBe(false);
  });
  it("ignores unrelated links", () => {
    expect(isPlaceHref("/en/about", "en")).toBe(false);
    expect(isPlaceHref("/en/places/beach/", "en")).toBe(true);
    expect(isPlaceHref("/fr/places/beach", "en")).toBe(false);
  });
  it("accepts a title containing double quotes", () => {
    expect(nameContainsTitle('Visit "Paradise" beach', '"Paradise"')).toBe(
      true,
    );
  });
});
