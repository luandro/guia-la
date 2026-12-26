// Kept equal to the app's LOCALES by app-a11y-rules.test.ts.
export const EXPECTED_LOCALES = ["en", "pt-BR", "es", "fr", "nl", "de"];

/**
 * The exported pages the app gate scans: the root locale picker, every
 * locale's places list, one detail page per locale (the first exported slug in
 * sort order, so the choice does not depend on directory order) and its
 * privacy page.
 * `detailSlugsFor(locale)` returns that locale's exported detail slugs.
 * `path` is the public URL a reviewer sees (static hosting serves an
 * extensionless route from its `.html` file); `file` is the exported file
 * the gate preflights.
 */
export function planAppPages(locales, detailSlugsFor) {
  const pages = [{ locale: null, kind: "root", path: "/", file: "index.html" }];
  const withoutDetail = [];
  for (const locale of locales) {
    pages.push({
      locale,
      kind: "list",
      path: `/${locale}/places/`,
      file: `${locale}/places/index.html`,
    });
    const slugs = [...detailSlugsFor(locale)].sort();
    if (slugs.length === 0) {
      withoutDetail.push(locale);
      continue;
    }
    const slug = slugs[0];
    pages.push({
      locale,
      kind: "detail",
      path: `/${locale}/places/${slug}`,
      file: `${locale}/places/${slug}.html`,
    });
    pages.push({
      locale,
      kind: "privacy",
      path: `/${locale}/privacy`,
      file: `${locale}/privacy.html`,
    });
  }
  return { pages, withoutDetail };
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

/**
 * True when a detail page rendered the app's not-found screen instead of a
 * place. `apps/app/src/app/+not-found.tsx` renders the localized
 * `notFound.title` as its h1; a place detail renders the place name.
 * `notFoundTitles` carries every locale's `notFound.title`, because the
 * not-found view falls back to `en` when the URL carries no valid locale.
 * Without this, a page that routes to the not-found screen is still scanned
 * by axe and can read as a clean detail page.
 */
export function isNotFoundDetail({ h1, notFoundTitles = [] }) {
  const heading = (h1 ?? "").trim();
  if (!heading) return false;
  return notFoundTitles.some((title) => (title ?? "").trim() === heading);
}
