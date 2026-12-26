import type { ComponentType } from "react";
import { ScrollView } from "react-native";

import type { ApiResult } from "@guia-la/api-client";
import type { Locale } from "@guia-la/core";
import type { TideData } from "@guia-la/contracts";
import { useTheme } from "@guia-la/ui";

import { BackToPlaces } from "@/components/back-to-places";
import { Screen } from "@/components/screen";
import { hasApi, readTides } from "@/data/api";
import { LocaleProvider } from "@/i18n/provider";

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

/**
 * The tides host (spec mvp-cotijuba 7): the screen behind the tides widget's
 * route. Unlike the other hosts it hands the read over: the widget's screen
 * runs the loader itself, with its own deadline and retry, because it needs
 * the whole answer (the envelope ends the curve's validity). It reads from
 * effects only: a static export renders the loading state and makes no
 * request (spec mvp-cotijuba 6).
 */
export default function TidesHost({ locale, t, widget }: TidesHostProps) {
  return (
    // Like every screen, the page runs under the route's locale provider:
    // it keeps the document's language in step on web.
    <LocaleProvider locale={locale}>
      <Screen testID="tides-host">
        <BackToPlaces locale={locale} t={t} />
        <HostBody locale={locale} t={t} widget={widget} />
      </Screen>
    </LocaleProvider>
  );
}

function HostBody({ locale, t, widget }: TidesHostProps) {
  const { tokens } = useTheme();
  if (!hasApi()) {
    return (
      // Without a loader the screen shows the state it is given. A build
      // with no API has nothing that trying again could change (spec
      // mvp-cotijuba 3), so it gets no loader, shows its error state (which
      // has no retry, and carries the page's one h1), and the weather card
      // sits under it as it does with an API.
      <ScrollView
        contentContainerStyle={{
          gap: tokens.spacing.md,
          padding: tokens.spacing.lg,
        }}
      >
        <widget.TidesScreen t={t} state="error" />
        <widget.WeatherCard t={t} />
      </ScrollView>
    );
  }
  return (
    // The panel is a plain view that brings its own padding: the host only
    // scrolls it, so a long curve and the weather card fit a phone.
    <ScrollView>
      {/* The loader is this module's reader, so its identity never changes
          and a re-render never restarts the read. With a loader the panel
          carries the page's one h1 (its title) in every state, and shows the
          weather card itself. */}
      <widget.TidesScreen t={t} load={readTides} locale={locale} />
    </ScrollView>
  );
}
