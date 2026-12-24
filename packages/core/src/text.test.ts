import { describe, expect, it } from "vitest";

import { isBlank } from "./text";

describe("isBlank", () => {
  it("treats empty and whitespace-only text as blank", () => {
    expect(isBlank("")).toBe(true);
    expect(isBlank(" \t\n\u00a0")).toBe(true);
    // NEXT LINE is whitespace in Unicode, but not for trim() or \s.
    expect(isBlank("\u0085")).toBe(true);
  });

  it("treats invisible format characters as blank", () => {
    expect(isBlank("\u200b")).toBe(true);
    expect(isBlank("\u2060")).toBe(true);
    expect(isBlank(" \u200b\u00a0")).toBe(true);
  });

  it("treats soft hyphens, joiners and variation selectors as blank", () => {
    expect(isBlank("\u00ad")).toBe(true);
    expect(isBlank("\u200c\u200d")).toBe(true);
    expect(isBlank("\ufe0f")).toBe(true);
  });

  it("treats the empty Braille pattern as blank", () => {
    // BRAILLE PATTERN BLANK has no dots, so it shows nothing.
    expect(isBlank("\u2800")).toBe(true);
    expect(isBlank(" \u2800\u200b")).toBe(true);
    // Next to a visible Braille sign the text is not blank.
    expect(isBlank("\u2801\u2800")).toBe(false);
  });

  it("keeps format characters that show a sign non-blank", () => {
    expect(isBlank("\u06dd")).toBe(false);
    expect(isBlank("\u0600")).toBe(false);
    expect(isBlank("\u070f")).toBe(false);
  });

  it("keeps text with any visible character non-blank", () => {
    expect(isBlank("\u200ba")).toBe(false);
    expect(isBlank("\u200d\ud83d\udc69\u200d\ud83d\udcbb")).toBe(false);
    expect(isBlank("a")).toBe(false);
  });
});
