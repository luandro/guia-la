import { useState, type ComponentType, type ReactNode } from "react";
import { Pressable, ScrollView } from "react-native";

import type { Locale } from "@guia-la/core";
import type {
  BoatData,
  BoatProvenanceData,
  BoatRouteData,
  BoatScheduleListData,
} from "@guia-la/contracts";
import { Heading, Text, useTheme, type HeadingLevel } from "@guia-la/ui";

import { BackToPlaces } from "@/components/back-to-places";
import { ErrorView, LoadingView } from "@/components/journey-ui";
import { Screen } from "@/components/screen";
import {
  hasApi,
  readBoatRoute,
  readBoatSchedules,
  readNextBoats,
} from "@/data/api";
import { useApiRead, type ApiReadReader } from "@/hooks/use-api-read";
import { LocaleProvider } from "@/i18n/provider";
import { linkTargetStyle } from "@/lib/link-target-style";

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
 * The transport widget as this host uses it. The host names the shape it
 * needs instead of importing the widget's own types: only generated files
 * may import a widget package, so the route hands the widget over as a
 * value, and the type-check of that route proves the two fit.
 */
export interface TransportWidget {
  NextDepartureCard: ComponentType<
    SectionProps & { data: BoatData | BoatProvenanceData }
  >;
  ScheduleList: ComponentType<
    SectionProps & {
      data: BoatScheduleListData;
      /** Opens a route's detail; the id is the server's route_id. */
      onOpenRoute?: (routeId: string) => void;
    }
  >;
  RouteDetail: ComponentType<SectionProps & { data: BoatRouteData }>;
}

export interface TransportHostProps extends SectionProps {
  locale: Locale;
  widget: TransportWidget;
}

/**
 * The transport host (spec mvp-cotijuba 5): the screen behind the transport
 * widget's route. It reads the API for the widget, one bounded read per
 * section (hooks/use-api-read.ts), so a failure in one hides nothing in the
 * other. It reads from effects only: a static export renders the loading
 * state and makes no request (spec mvp-cotijuba 6).
 */
export default function TransportHost({
  locale,
  t,
  widget,
}: TransportHostProps) {
  return (
    // The shared state views read the translator through react-i18next, like
    // every screen, so the host carries the route's locale provider.
    <LocaleProvider locale={locale}>
      <Screen testID="transport-host">
        <HostBody locale={locale} t={t} widget={widget} />
      </Screen>
    </LocaleProvider>
  );
}

function HostBody({ locale, t, widget }: TransportHostProps) {
  // The route the visitor opened (the server's route_id); null on the list.
  const [routeId, setRouteId] = useState<string | null>(null);
  const api = hasApi();
  const { tokens } = useTheme();
  const side = tokens.spacing.lg;

  if (routeId !== null) {
    return (
      <ScrollView
        contentContainerStyle={{
          gap: tokens.spacing.md,
          paddingVertical: tokens.spacing.lg,
        }}
      >
        <Pressable
          testID="transport-back"
          accessibilityRole="button"
          onPress={() => setRouteId(null)}
          style={[linkTargetStyle(tokens), { paddingHorizontal: side }]}
        >
          <Text variant="label" style={{ color: tokens.colors.primary }}>
            {t("common.back")}
          </Text>
        </Pressable>
        <ReadView
          key="route"
          input={`${locale}/${routeId}`}
          read={api ? () => readBoatRoute(routeId) : null}
          t={t}
          headingLevel={1}
        >
          {(data) => <widget.RouteDetail data={data} t={t} locale={locale} />}
        </ReadView>
      </ScrollView>
    );
  }

  return (
    <>
      <BackToPlaces locale={locale} t={t} />
      <ScrollView
        contentContainerStyle={{
          gap: tokens.spacing.md,
          paddingVertical: tokens.spacing.lg,
        }}
      >
        {/* The page's one h1: the widget's own headings sit under it. */}
        <Heading level={1} style={{ paddingHorizontal: side }}>
          {t("widgets.transport.title")}
        </Heading>
        {/* Each section is its own read (keyed, so none inherits the state of
          the section that held its place on the other view). */}
        <ReadView
          key="next"
          input={locale}
          read={api ? readNextBoats : null}
          t={t}
          headingLevel={2}
        >
          {(data) => (
            <widget.NextDepartureCard data={data} t={t} locale={locale} />
          )}
        </ReadView>
        <ReadView
          key="schedules"
          input={locale}
          read={api ? readBoatSchedules : null}
          t={t}
          headingLevel={2}
        >
          {(data) => (
            <widget.ScheduleList
              data={data}
              t={t}
              locale={locale}
              onOpenRoute={setRouteId}
            />
          )}
        </ReadView>
      </ScrollView>
    </>
  );
}

/**
 * One read of the API with its own loading, error and retry state. `input`
 * names what the read depends on (the locale, an open route): a change
 * starts a new read and the screen is loading at once. `read` is null when
 * the build has no API.
 */
function ReadView<T>({
  input,
  read,
  t,
  headingLevel,
  children,
}: {
  input: string;
  read: ApiReadReader<T> | null;
  t: Translate;
  /** The error title's level: 1 when the read is the page's only content. */
  headingLevel: HeadingLevel;
  children: (data: T) => ReactNode;
}) {
  const { state, retry } = useApiRead(input, read);
  if (state.status === "loading") {
    return <LoadingView label={t("widgets.transport.loading")} />;
  }
  if (state.status === "error") {
    return (
      <ErrorView
        error={state.error}
        description={t("widgets.transport.error")}
        // A build with no API has nothing to gain from trying again, so the
        // control that could only look live is left out.
        retry={state.error.kind === "unavailable" ? undefined : retry}
        headingLevel={headingLevel}
      />
    );
  }
  return children(state.data);
}
