import type { ComponentType } from "react";
import { View } from "react-native";

import type { Locale } from "@guia-la/core";
import type { LocalServiceData } from "@guia-la/contracts";
import { Heading, useTheme } from "@guia-la/ui";

import { BackToPlaces } from "@/components/back-to-places";
import { Screen } from "@/components/screen";
import { hasApi, listLocalServices } from "@/data/api";
import { useApiRead } from "@/hooks/use-api-read";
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

/**
 * The local services host (spec mvp-cotijuba 7): the screen behind the local
 * services widget's route. One bounded read with retry
 * (hooks/use-api-read.ts), mapped onto the widget's screen, which owns every
 * string and the layout. It reads from effects only: a static export renders
 * the loading state and makes no request (spec mvp-cotijuba 6).
 *
 * The page keeps exactly one h1. The screen carries it in every state but
 * loading (the error and empty titles, and the directory's own title), so
 * the host adds one there and nowhere else.
 */
export default function LocalServicesHost({
  locale,
  t,
  widget,
}: LocalServicesHostProps) {
  return (
    // Like every screen, the page runs under the route's locale provider:
    // it keeps the document's language in step on web.
    <LocaleProvider locale={locale}>
      <Screen testID="local-services-host">
        <BackToPlaces locale={locale} t={t} />
        <HostBody locale={locale} t={t} widget={widget} />
      </Screen>
    </LocaleProvider>
  );
}

function HostBody({ locale, t, widget }: LocalServicesHostProps) {
  const { tokens } = useTheme();
  // The locale is the input: a new one starts a new read, in that locale,
  // and nothing of the previous one stays on screen (spec mvp-cotijuba 4).
  const { state, retry } = useApiRead(
    locale,
    hasApi() ? () => listLocalServices(locale) : null,
  );

  if (state.status === "loading") {
    return (
      // The screen's loading state is a bare skeleton. The title sits where
      // the directory will carry it, in the screen's own spacing.
      <View style={{ gap: tokens.spacing.md, padding: tokens.spacing.md }}>
        <Heading level={1}>{t("widgets.local-services.title")}</Heading>
        <widget.LocalServicesScreen state="loading" t={t} locale={locale} />
      </View>
    );
  }
  if (state.status === "error") {
    return (
      <widget.LocalServicesScreen
        state="error"
        t={t}
        locale={locale}
        // A build with no API has nothing to gain from trying again, so the
        // control that could only look live is left out.
        onRetry={state.error.kind === "unavailable" ? undefined : retry}
      />
    );
  }
  // The screen scrolls the directory itself, so nothing may wrap it in
  // another scroller. The call is the screen's own too: `onCall` is left
  // unset, so the widget opens the tel: link.
  return (
    <widget.LocalServicesScreen
      state={state.data.length === 0 ? "empty" : "ready"}
      t={t}
      locale={locale}
      services={state.data}
    />
  );
}
