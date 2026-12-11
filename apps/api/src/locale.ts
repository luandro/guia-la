import { contentEntrySchema } from "@guia-la/core";
import type { Locale } from "@guia-la/core";
import type { LocalizedValue } from "@guia-la/contracts";

type Field = "name" | "summary";

const entryOf = (
  content: unknown,
  locale: Locale,
): Record<string, unknown> | null => {
  if (typeof content !== "object" || content === null) return null;
  if (!Object.hasOwn(content, locale)) return null;
  const entry = (content as Record<string, unknown>)[locale];
  return typeof entry === "object" && entry !== null
    ? (entry as Record<string, unknown>)
    : null;
};

/**
 * A place is servable only with a complete, valid default-locale entry: the
 * fallback every translation relies on (D-14). Checked before anything is
 * served or counted against a limit.
 */
export const hasDefaultEntry = (content: unknown, defaultLocale: Locale) =>
  contentEntrySchema.safeParse(entryOf(content, defaultLocale)).success;

/** One field from one locale's entry, with that entry's own marker. */
function fieldOf(content: unknown, locale: Locale, field: Field) {
  const entry = entryOf(content, locale);
  const text = entry?.[field];
  const mt = entry?.machineTranslated;
  if (typeof text !== "string" || text.length === 0) return null;
  if (typeof mt !== "boolean") return null;
  return { value: text, machineTranslated: mt };
}

/**
 * Per-field resolution (D-14, resolveContent semantics): this field in the
 * requested locale if present, else in the destination default marked
 * fallback. Each field decides alone and keeps its supplying entry's
 * machineTranslated flag. Null when neither holds it.
 */
export function localize(
  content: unknown,
  field: Field,
  locale: Locale,
  defaultLocale: Locale,
): LocalizedValue | null {
  const exact = fieldOf(content, locale, field);
  if (exact) return { ...exact, locale, fallback: false };
  if (locale === defaultLocale) return null;
  const base = fieldOf(content, defaultLocale, field);
  return base ? { ...base, locale: defaultLocale, fallback: true } : null;
}

const MAX_HEADER = 500;
const MAX_TAGS = 20;

/**
 * Accept-Language, simply: tags ordered by q (stable, q=0 dropped), the first
 * the destination supports wins (exact tag, case-insensitive, or its bare
 * language: pt matches pt-BR). Anything unusable gives null (the default).
 */
export function negotiateLocale(
  header: string | undefined,
  supported: readonly Locale[],
): Locale | null {
  if (header === undefined || header.length > MAX_HEADER) return null;
  const tags = header
    .split(",")
    .slice(0, MAX_TAGS)
    .map((part, index) => {
      const [tag = "", ...params] = part.trim().split(";");
      // A malformed q makes the tag unusable (NaN fails the filter below).
      const qParam = params.find((p) => /^\s*q\s*=/i.test(p));
      const q =
        qParam === undefined
          ? 1
          : Number(/^\s*q=(\d(?:\.\d{0,3})?)\s*$/i.exec(qParam)?.[1] ?? NaN);
      return { tag: tag.trim().toLowerCase(), q, index };
    })
    .filter(
      (t) => /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/.test(t.tag) && t.q > 0 && t.q <= 1,
    )
    .sort((a, b) => b.q - a.q || a.index - b.index);
  for (const { tag } of tags) {
    const exact = supported.find((l) => l.toLowerCase() === tag);
    if (exact) return exact;
    const lang = tag.split("-")[0];
    const loose = supported.find((l) => l.toLowerCase().split("-")[0] === lang);
    if (loose) return loose;
  }
  return null;
}
