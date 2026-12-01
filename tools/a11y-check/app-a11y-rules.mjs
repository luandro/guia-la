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

export function titleNamePattern(title) {
  return new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
}

export function nameContainsTitle(name, title) {
  return Boolean(title) && titleNamePattern(title).test(name);
}
