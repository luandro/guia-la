import { contentEntrySchema } from "@guia-la/core";
import type { Locale } from "@guia-la/core";
import type { LocalizedValue } from "@guia-la/contracts";

/**
 * Per-field resolution (D-14, resolveContent semantics): the requested
 * locale's value if present, else the destination default's value marked
 * fallback. Null when neither holds a valid entry (the place is unservable).
 */
export function localize(
  content: unknown,
  field: "name" | "summary",
  locale: Locale,
  defaultLocale: Locale,
): LocalizedValue | null {
  const pick = (l: Locale) => {
    if (typeof content !== "object" || content === null) return null;
    if (!Object.hasOwn(content, l)) return null;
    const parsed = contentEntrySchema.safeParse(
      (content as Record<string, unknown>)[l],
    );
    return parsed.success ? parsed.data : null;
  };
  const exact = pick(locale);
  if (exact) {
    return {
      value: exact[field],
      locale,
      fallback: false,
      machineTranslated: exact.machineTranslated,
    };
  }
  const fallback = locale === defaultLocale ? null : pick(defaultLocale);
  if (!fallback) return null;
  return {
    value: fallback[field],
    locale: defaultLocale,
    fallback: true,
    machineTranslated: fallback.machineTranslated,
  };
}
