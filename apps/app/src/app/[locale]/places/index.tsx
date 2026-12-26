import { Link, useLocalSearchParams } from "expo-router";
import type { Metadata } from "expo-router/server";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import { resolveContent, type Locale, type Place } from "@guia-la/core";
import { Heading, ListRow, Text, useTheme } from "@guia-la/ui";

import {
  EmptyView,
  ErrorView,
  LoadingView,
  MachineTranslatedBadge,
  OfflineHint,
  ShowingOriginalBadge,
} from "@/components/journey-ui";
import { NotFoundView } from "@/components/not-found-view";
import { PlaceCover } from "@/components/place-photos";
import { Screen } from "@/components/screen";
import { SiteLinks } from "@/components/site-links";
import type { DestinationKey } from "@/config/env";
import { getJourneyDataset } from "@/data/destination";
import { MAP_AREAS } from "@/data/map-area";
import { registry } from "@/generated/registry";
import { useDestination } from "@/hooks/use-destination";
import { createT, isLocale, LOCALES } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";
import { linkTargetStyle } from "@/lib/link-target-style";
import {
  destinationOgImage,
  languageAlternates,
  ogAlternateLocales,
  ogLocale,
} from "@/lib/metadata";
import { placeRowLinkAccessibilityLabel } from "@/lib/place-row-link-accessibility";
import {
  CONNECTED_WIDGETS,
  useVisibleWidgets,
  widgetTitleKey,
} from "@/lib/visible-widgets";

/**
 * Places list (task 02-9): /<locale>/places — one static page per locale.
 * Phase 03, task 5 cut-over: rows are the @guia-la/ui ListRow inside the
 * expo-router Link (the anchor must stay for raw-HTML SEO), colors and
 * type come from useTheme tokens.
 */

type Params = Record<string, string | string[]>;

export function generateStaticParams(): Params[] {
  return LOCALES.map((locale) => ({ locale }));
}

export function generateMetadata(_request: unknown, params: Params): Metadata {
  const rawLocale = String(params.locale);
  if (!isLocale(rawLocale)) return {};
  const locale: Locale = rawLocale;

  const dataset = getJourneyDataset();
  if (!dataset.ok) return {};
  const { destination } = dataset.value;

  const t = createT(locale);
  const title = t("meta.placesTitle", { destination: destination.name });
  const description = t("meta.placesDescription", {
    destination: destination.name,
  });
  return {
    title,
    description,
    alternates: {
      // x-default is the language picker ("/") — the list pages point at it
      // and it lists them back (reciprocity, PR #14 review).
      languages: languageAlternates((l) => `/${l}/places`, "/"),
    },
    openGraph: {
      title,
      description,
      locale: ogLocale(locale),
      alternateLocale: ogAlternateLocales(locale),
      type: "website",
      images: [destinationOgImage],
    },
  };
}

export default function PlacesList() {
  const { locale } = useLocalSearchParams<{ locale: string }>();
  if (!isLocale(locale)) {
    return <NotFoundView />;
  }
  return (
    <LocaleProvider locale={locale}>
      <ListContent />
    </LocaleProvider>
  );
}

function ListContent() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language as Locale;
  const { tokens } = useTheme();
  const { state, retry } = useDestination();
  const destination = state.data?.destination;

  return (
    <Screen>
      <OfflineHint visible={state.offline} />
      {state.status === "loading" && <LoadingView />}
      {state.status === "empty" && <EmptyView />}
      {state.status === "error" && state.error && (
        <ErrorView error={state.error} retry={retry} />
      )}
      {state.status === "loaded" && state.data && (
        // Plain ScrollView + map (no virtualization): a virtualized list
        // renders only its initial window in the static export, dropping
        // detail links from the raw HTML beyond ~10 places (PR #14 review).
        // The a11y:app gate depends on this test ID to find the list.
        <ScrollView testID="places-list">
          <View
            style={{
              gap: tokens.spacing.xs,
              padding: tokens.spacing.lg,
            }}
          >
            <Heading level={1}>
              {t("places.listTitle", { destination: destination?.name })}
            </Heading>
            <Text variant="bodySmall">
              {t("places.count", { count: state.data.places.length })}
            </Text>
          </View>
          <View
            style={{
              gap: tokens.spacing.sm,
              paddingHorizontal: tokens.spacing.lg,
              paddingBottom: tokens.spacing.sm,
            }}
          >
            <Link href={`/${locale}/widgets/places`} asChild>
              <Pressable testID="map-link" style={linkTargetStyle(tokens)}>
                <Text variant="body" style={{ color: tokens.colors.primary }}>
                  {t("widgets.places.mapTitle")}
                </Text>
              </Pressable>
            </Link>
            <registry.places.SaveOffline
              locale={locale}
              bounds={MAP_AREAS[state.data.destination.id].bounds}
              t={createT(locale)}
            />
          </View>
          <WidgetLinks
            locale={locale}
            destination={state.data.destination.id}
          />
          {state.data.places.map((place) => (
            <PlaceRow
              key={place.id}
              place={place}
              locale={locale}
              defaultLocale={state.data?.destination.defaultLocale}
              categoryLabel={categoryLabel(
                state.data?.categories,
                place,
                locale,
              )}
            />
          ))}
          <View style={{ padding: tokens.spacing.lg }}>
            <SiteLinks locale={locale} />
          </View>
        </ScrollView>
      )}
    </Screen>
  );
}

function WidgetLinks({
  locale,
  destination,
}: {
  locale: Locale;
  destination: DestinationKey;
}) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  // Same visible set as the root page: narrow the composed registry to this
  // destination on every platform. The flagship profile (used by phone
  // builds) holds every destination's widgets together, so native cannot
  // rely on the registry already being one destination's.
  const visibleWidgets = useVisibleWidgets(destination);
  // Only connected screens: a placeholder has nothing to show and no way
  // back. The map of the places widget has its own link above.
  const linked = Object.entries(visibleWidgets).filter(
    ([id]) => id !== "places" && CONNECTED_WIDGETS.includes(id),
  );
  if (linked.length === 0) return null;
  return (
    <View
      style={{
        gap: tokens.spacing.xs,
        paddingHorizontal: tokens.spacing.lg,
        paddingBottom: tokens.spacing.sm,
      }}
    >
      {linked.map(([id, widget]) => (
        <Link key={id} href={`/${locale}/widgets/${id}`} asChild>
          <Pressable
            testID={`widget-link-${id}`}
            style={linkTargetStyle(tokens)}
          >
            <Text variant="body" style={{ color: tokens.colors.primary }}>
              {t(widgetTitleKey(id, widget))}
            </Text>
          </Pressable>
        </Link>
      ))}
    </View>
  );
}

function categoryLabel(
  categories: { id: string; label: Record<Locale, string> }[] | undefined,
  place: Place,
  locale: Locale,
): string | undefined {
  return categories?.find((category) => category.id === place.category)?.label[
    locale
  ];
}

function PlaceRow({
  place,
  locale,
  defaultLocale,
  categoryLabel: label,
}: {
  place: Place;
  locale: Locale;
  defaultLocale: Locale | undefined;
  categoryLabel: string | undefined;
}) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const content = resolveContent(place, locale, defaultLocale ?? "pt-BR");
  const showOriginal = content.isFallback;
  const showMachine = content.machineTranslated;
  // The same strings the visible Chips render (journey-ui), in sight
  // order — the native explicit label must carry them.
  const markers: string[] = [];
  if (showOriginal) {
    markers.push(t("common.showingOriginal", { locale: content.locale }));
  }
  if (showMachine) {
    markers.push(t("common.machineTranslated"));
  }
  return (
    // Link stays the outer element: the static export needs real anchors
    // linking every detail slug (s1-assert), so the row's visuals come
    // from the non-pressable ListRow, not from a nested Pressable (PR #19
    // review round 4: the label speaks everything the row shows).
    <Link
      href={`/${locale}/places/${place.slug}`}
      // react-native-web makes a View inside a link inline-flex, so the row
      // and its divider shrink to the text; a flex column stretches them.
      style={{ display: "flex", flexDirection: "column" }}
      // On web omit the explicit label for WCAG 2.5.3 Label-in-Name:
      // axe label-content-name-mismatch on the s1 export, 2026-12-01.
      // Native naming must be verified with VoiceOver/TalkBack before release.
      accessibilityLabel={placeRowLinkAccessibilityLabel(Platform.OS, {
        title: content.name,
        category: label,
        markers,
      })}
    >
      <PlaceCover place={place} />
      <ListRow
        title={content.name}
        description={label}
        separator
        // Badges sit under the name, in the title column, and wrap: as a
        // trailing sibling they could take the row's width from the place
        // name on narrow screens or at large text (codex review on #19).
        below={
          showOriginal || showMachine ? (
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                gap: tokens.spacing.sm,
                alignItems: "center",
              }}
            >
              {showOriginal && <ShowingOriginalBadge locale={content.locale} />}
              {showMachine && <MachineTranslatedBadge />}
            </View>
          ) : undefined
        }
      />
    </Link>
  );
}
