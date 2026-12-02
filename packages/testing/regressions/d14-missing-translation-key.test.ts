import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { compareCatalogs } from "../../../tools/i18n-check/i18n-check.mjs";

/**
 * Trap `d14-missing-translation-key` (decision D-14).
 *
 * Failure class: a locale catalog lacks a key the UI renders, so a reader
 * sees a fallback or a raw dotted key. The trap runs the real i18n
 * completeness check (`tools/i18n-check/i18n-check.mjs`) against the shipped
 * catalogs with one key removed, and requires the failure to name both the
 * locale and the key.
 *
 * Nothing is mocked: the catalogs are the real JSON the app ships.
 */

type Catalog = Record<string, unknown>;

function catalog(locale: string): Catalog {
  const raw = readFileSync(
    new URL(
      `../../../apps/app/src/i18n/locales/${locale}.json`,
      import.meta.url,
    ),
    "utf8",
  );
  return JSON.parse(raw) as Catalog;
}

/** Remove one dotted key from a clone; the source catalog is untouched. */
function withoutKey(source: Catalog, dotted: string): Catalog {
  const copy = structuredClone(source);
  // A literal dotted key (i18next accepts both shapes) is one top-level key;
  // otherwise walk the nested form.
  if (Object.hasOwn(copy, dotted)) {
    delete copy[dotted];
    return copy;
  }
  const segments = dotted.split(".");
  let node: Catalog = copy;
  for (const segment of segments.slice(0, -1)) {
    node = node[segment] as Catalog;
  }
  delete node[segments[segments.length - 1] as string];
  return copy;
}

const LOCALES = ["en", "pt-BR", "es", "fr", "nl", "de"] as const;

describe("d14-missing-translation-key (D-14)", () => {
  it("fails a catalog with one key removed, naming the locale and the key", () => {
    const problems = compareCatalogs(catalog("en"), {
      de: withoutKey(catalog("de"), "places.listTitle"),
    });
    expect(problems).toContain("de: missing key places.listTitle");
  });

  it("fails when the removed key is written as a literal dotted path", () => {
    const reference = { places: { listTitle: "Places in {{destination}}" } };
    const candidate = withoutKey(
      { "places.listTitle": "Lugares em {{destination}}" },
      "places.listTitle",
    );
    const problems = compareCatalogs(reference, { nl: candidate });
    expect(problems).toContain("nl: missing key places.listTitle");
  });

  it("keeps every shipped catalog complete, so the trap is not accusing real data", () => {
    const catalogs = Object.fromEntries(
      LOCALES.map((locale) => [locale, catalog(locale)]),
    ) as Record<(typeof LOCALES)[number], Catalog>;
    const { en: reference, ...candidates } = catalogs;
    expect(compareCatalogs(reference, candidates)).toEqual([]);
  });
});
