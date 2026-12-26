import { createInstance, type i18n as I18nInstance } from "i18next";

import { UI_LOCALES, type Locale } from "@guia-la/core";

import de from "./locales/de.json";
import en from "./locales/en.json";
import es from "./locales/es.json";
import fr from "./locales/fr.json";
import nl from "./locales/nl.json";
import ptBR from "./locales/pt-BR.json";

// Merged widget catalogs (Phase 06 unit 06-4b): written by `pnpm compose`
// under src/generated/ from each included widget's own locales, keys under
// `widgets.<id>.`. Git-ignored and regenerated before any consumer runs;
// the hand-authored catalogs above are never rewritten by the generator.
import deWidgets from "../generated/locales/de.json";
import enWidgets from "../generated/locales/en.json";
import esWidgets from "../generated/locales/es.json";
import frWidgets from "../generated/locales/fr.json";
import nlWidgets from "../generated/locales/nl.json";
import ptBRWidgets from "../generated/locales/pt-BR.json";

/**
 * i18n runtime (D-14, chosen by the spike — docs/features/phase-02-skeleton/
 * i18n-spike.md). One synchronously-initialized i18next instance per locale,
 * created on demand and cached. Static export renders each page under its
 * route locale's instance, so `t()` is available synchronously — including
 * inside `generateMetadata` at build time.
 */

// Core's UI_LOCALES is the single source of truth for the shipping locales.
export const LOCALES = UI_LOCALES;

type WidgetCatalogStrings = Record<string, Record<string, unknown>>;

/**
 * Merge one locale's generated widget strings under `widgets.<id>.`.
 * Compose fails on any key collision with the hand-authored catalogs, so
 * the only overlap possible here is the `widgets` namespace itself.
 */
function withWidgets<T extends object>(
  catalog: T,
  generated: { widgets: WidgetCatalogStrings },
): T & { widgets: WidgetCatalogStrings } {
  const existing = (catalog as { widgets?: WidgetCatalogStrings }).widgets;
  return { ...catalog, widgets: { ...existing, ...generated.widgets } };
}

export const catalogs = {
  en: withWidgets(en, enWidgets),
  "pt-BR": withWidgets(ptBR, ptBRWidgets),
  es: withWidgets(es, esWidgets),
  fr: withWidgets(fr, frWidgets),
  nl: withWidgets(nl, nlWidgets),
  de: withWidgets(de, deWidgets),
} as const;

export type Catalog = (typeof catalogs)[Locale];

const instances = new Map<Locale, I18nInstance>();

/** The cached, synchronously-initialized i18next instance for a locale. */
export function getI18n(locale: Locale): I18nInstance {
  let instance = instances.get(locale);
  if (!instance) {
    instance = createInstance();
    instance.init({
      lng: locale,
      // CI (tools/i18n-check) guarantees complete catalogs; en is a runtime
      // safety net, never a shipping strategy.
      fallbackLng: "en",
      resources: Object.fromEntries(
        LOCALES.map((l) => [l, { translation: catalogs[l] }]),
      ) as Record<string, { translation: typeof en }>,
      interpolation: { escapeValue: false },
    });
    instances.set(locale, instance);
  }
  return instance;
}

/** A bound `t` for one locale — the pure-code seam used by metadata builders. */
export function createT(locale: Locale) {
  const instance = getI18n(locale);
  // The plain signature widgets declare; i18next's own overloads do not fit it.
  return (key: string, options?: Record<string, string | number>): string =>
    instance.t(key, options ?? {});
}

/** Is this string one of the six route locales? Unknown values not-found. */
export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}
