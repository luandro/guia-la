// Kept equal to the app's LOCALES by app-a11y-rules.test.ts.
export const EXPECTED_LOCALES = ["en", "pt-BR", "es", "fr", "nl", "de"];

export function missingLocalePages(expected, present) {
  return expected.filter((locale) => !present.includes(locale));
}

export function isPlaceHref(href, locale) {
  const prefix = `/${locale}/places/`;
  if (!href?.startsWith(prefix)) return false;
  return /^[^/?#]+\/?$/.test(href.slice(prefix.length));
}

export function placeLinkCountValid(actual, expected) {
  return expected > 0 && actual === expected;
}

export function compareSlugs(linked, exported) {
  const counts = new Map();
  for (const slug of linked) counts.set(slug, (counts.get(slug) ?? 0) + 1);
  const exportedSet = new Set(exported);
  return {
    missing: [...exportedSet].filter((slug) => !counts.has(slug)).sort(),
    extra: [...counts.keys()].filter((slug) => !exportedSet.has(slug)).sort(),
    duplicates: [...counts]
      .filter(([, count]) => count > 1)
      .map(([slug]) => slug)
      .sort(),
  };
}

export function titleNamePattern(title) {
  return new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
}

export function nameContainsTitle(name, title) {
  return Boolean(title) && titleNamePattern(title).test(name);
}
