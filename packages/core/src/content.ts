import type { ContentEntry, Locale, Place } from "./domain";
import type { LocalizedNote } from "./place-details";

/** A place's content resolved for one UI locale (D-14). */
export interface ResolvedContent {
  name: string;
  summary: string;
  /** The locale actually returned — the requested one, or the fallback. */
  locale: Locale;
  /** True when the requested locale was missing and the default was used. */
  isFallback: boolean;
  machineTranslated: boolean;
}

/** An optional localized note resolved for one UI locale (D-14). */
export interface ResolvedNote {
  text: string;
  locale: Locale;
  isFallback: boolean;
}

/**
 * Resolve a place's content for a locale, falling back to the destination's
 * default locale. The fallback is marked (`isFallback: true`,
 * `locale: defaultLocale`) so the UI can show the visible
 * "showing original" marker — never a silent fallback (D-14).
 */
export function resolveContent(
  place: Place,
  locale: Locale,
  defaultLocale: Locale,
): ResolvedContent {
  const exact: ContentEntry | undefined = place.content[locale];
  if (exact) {
    return {
      name: exact.name,
      summary: exact.summary,
      locale,
      isFallback: false,
      machineTranslated: exact.machineTranslated,
    };
  }

  const fallback: ContentEntry | undefined = place.content[defaultLocale];
  if (!fallback) {
    // Unreachable through the loader (it validates default-locale presence);
    // kept as a loud programming-error guard, not a UI path.
    throw new Error(
      `place ${place.id} has no content for ${locale} or default ${defaultLocale}`,
    );
  }
  return {
    name: fallback.name,
    summary: fallback.summary,
    locale: defaultLocale,
    isFallback: true,
    machineTranslated: fallback.machineTranslated,
  };
}

/**
 * Resolve an optional localized place note (`howToGetThere`, `tips`) using
 * the same fallback rule as `resolveContent`: exact locale, else the
 * destination default marked `isFallback: true`, else null.
 */
export function resolveNote(
  note: LocalizedNote | undefined,
  locale: Locale,
  defaultLocale: Locale,
): ResolvedNote | null {
  if (!note) return null;
  const exact = note[locale];
  if (exact !== undefined) {
    return { text: exact, locale, isFallback: false };
  }
  const fallback = note[defaultLocale];
  if (fallback !== undefined) {
    return { text: fallback, locale: defaultLocale, isFallback: true };
  }
  return null;
}
