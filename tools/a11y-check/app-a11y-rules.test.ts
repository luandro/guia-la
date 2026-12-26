import { describe, expect, it } from "vitest";
import { LOCALES } from "../../apps/app/src/i18n/index.js";
import {
  EXPECTED_LOCALES,
  planAppPages,
  isPlaceHref,
  placeLinkCountValid,
  nameContainsTitle,
  compareSlugs,
  isNotFoundDetail,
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
  it("plans the root, then the list, one detail page and the privacy page per locale", () => {
    const { pages, withoutDetail } = planAppPages(["en", "fr"], (locale) =>
      locale === "en" ? ["beach", "forest"] : ["praia"],
    );
    expect(withoutDetail).toEqual([]);
    expect(pages).toEqual([
      { locale: null, kind: "root", path: "/", file: "index.html" },
      {
        locale: "en",
        kind: "list",
        path: "/en/places/",
        file: "en/places/index.html",
      },
      {
        locale: "en",
        kind: "detail",
        path: "/en/places/beach",
        file: "en/places/beach.html",
      },
      {
        locale: "en",
        kind: "privacy",
        path: "/en/privacy",
        file: "en/privacy.html",
      },
      {
        locale: "fr",
        kind: "list",
        path: "/fr/places/",
        file: "fr/places/index.html",
      },
      {
        locale: "fr",
        kind: "detail",
        path: "/fr/places/praia",
        file: "fr/places/praia.html",
      },
      {
        locale: "fr",
        kind: "privacy",
        path: "/fr/privacy",
        file: "fr/privacy.html",
      },
    ]);
  });
  it("chooses the first exported slug in sort order, not directory order", () => {
    const { pages } = planAppPages(["en"], () => ["zebra", "beach"]);
    expect(pages[2]?.file).toBe("en/places/beach.html");
  });
  it("reports a locale whose export has no detail page", () => {
    const { pages, withoutDetail } = planAppPages(["en", "fr"], (locale) =>
      locale === "en" ? ["beach"] : [],
    );
    expect(withoutDetail).toEqual(["fr"]);
    expect(pages.map((page) => page.path)).toEqual([
      "/",
      "/en/places/",
      "/en/places/beach",
      "/en/privacy",
      "/fr/places/",
    ]);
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

describe("not-found detail guard", () => {
  // The app's +not-found route renders notFound.title as its h1
  // (apps/app/src/app/+not-found.tsx -> not-found-view.tsx).
  const notFoundTitles = [
    "Page not found",
    "Página não encontrada",
    "Page introuvable",
  ];

  it("accepts a detail page whose heading is the place", () => {
    expect(
      isNotFoundDetail({
        h1: "Barraca Três Coqueiros",
        notFoundTitles,
      }),
    ).toBe(false);
  });

  it("rejects a detail page rendering the not-found screen", () => {
    expect(isNotFoundDetail({ h1: "Page not found", notFoundTitles })).toBe(
      true,
    );
  });

  it("ignores surrounding whitespace when matching the not-found heading", () => {
    expect(
      isNotFoundDetail({ h1: "  Página não encontrada\n", notFoundTitles }),
    ).toBe(true);
  });
});
