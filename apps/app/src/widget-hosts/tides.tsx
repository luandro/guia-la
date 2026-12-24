import type { ComponentType } from "react";

import type { ApiResult } from "@guia-la/api-client";
import type { Locale } from "@guia-la/core";
import type { TideData } from "@guia-la/contracts";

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
 * The tides widget as this host uses it. As in transport.tsx, the host names
 * the shape it needs instead of importing the widget's own types: only
 * generated files may import a widget package, so the route hands the widget
 * over as a value, and the type-check of that route proves the two fit.
 */
export interface TidesWidget {
  TidesScreen: ComponentType<{
    t: Translate;
    /** Set only when the host has no loader to give: the screen shows that state. */
    state?: "error";
    /**
     * Reads the destination's tide answer, whole. The screen runs the loader
     * itself and bounds it with its own deadline and retry.
     */
    load?: () => Promise<ApiResult<TideData>>;
    /** Number and date formatting locale; the strings come from `t`. */
    locale?: string;
  }>;
  /** Says weather is unavailable in v1. It takes no data. */
  WeatherCard: ComponentType<{ t: Translate }>;
}

export interface TidesHostProps extends SectionProps {
  locale: Locale;
  widget: TidesWidget;
}

export default function TidesHost(_props: TidesHostProps) {
  return null;
}
