import { describe, expect, it } from "vitest";

import { createT } from "@/i18n";

import { placeRowLinkAccessibilityLabel } from "./place-row-link-accessibility";

/**
 * The web/native split for the places-list Link's accessible name (WCAG
 * 2.5.3 Label-in-Name, axe label-content-name-mismatch, 2026-12-01). On web
 * the Link carries no explicit label — react-native-web composes the name
 * from the row's children, so the visible text is always in the name. On
 * native the existing composed label is kept until VoiceOver/TalkBack
 * verification.
 */
describe("placeRowLinkAccessibilityLabel", () => {
  const parts = () => {
    const t = createT("en");
    return {
      title: "Praia do Farol",
      category: "Beach",
      markers: [
        t("common.showingOriginal", { locale: "pt-BR" }),
        t("common.machineTranslated"),
      ],
    };
  };
  const composed =
    "Praia do Farol, Beach, Showing original (Português), Machine translated";

  it("passes no accessible label on web (name composed from children)", () => {
    expect(placeRowLinkAccessibilityLabel("web", parts())).toBeUndefined();
  });

  it("keeps the composed label on ios", () => {
    expect(placeRowLinkAccessibilityLabel("ios", parts())).toBe(composed);
  });

  it("keeps the composed label on android", () => {
    expect(placeRowLinkAccessibilityLabel("android", parts())).toBe(composed);
  });
});
