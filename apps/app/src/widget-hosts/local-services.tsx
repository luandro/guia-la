import type { ComponentType } from "react";

import type { Locale } from "@guia-la/core";
import type { LocalServiceData } from "@guia-la/contracts";

/** A translate function: the route's createT(locale), or a test stand-in. */
type Translate = (
  key: string,
  options?: Record<string, string | number>,
) => string;

interface SectionProps {
  t: Translate;
  /** The route locale, for date formatting. */
  locale: string;
}

/**
 * The local services widget as this host uses it. As in transport.tsx, the
 * host names the shape it needs instead of importing the widget's own types:
 * only generated files may import a widget package, so the route hands the
 * widget over as a value, and the type-check of that route proves the two
 * fit.
 */
export interface LocalServicesWidget {
  LocalServicesScreen: ComponentType<{
    state: "loading" | "empty" | "error" | "ready";
    t: Translate;
    /** The directory, for state "ready". */
    services?: readonly LocalServiceData[];
    /** The error card's retry. Left out, the card has no button. */
    onRetry?: () => void;
    /** Locale of the checked-at dates; the strings come from `t`. */
    locale?: string;
  }>;
}

export interface LocalServicesHostProps extends SectionProps {
  locale: Locale;
  widget: LocalServicesWidget;
}

export default function LocalServicesHost(_props: LocalServicesHostProps) {
  return null;
}
