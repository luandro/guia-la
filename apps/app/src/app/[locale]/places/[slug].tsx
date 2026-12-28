import { Link, useLocalSearchParams, type Href } from "expo-router";
import type { Metadata } from "expo-router/server";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useTranslation } from "react-i18next";

import {
  resolveContent,
  resolveNote,
  type Locale,
  type Place,
} from "@guia-la/core";
import { Chip, Heading, Text, useTheme } from "@guia-la/ui";

import { BackButton } from "@/components/back-button";
import { FavoriteButton } from "@/components/favorite-button";
import { Icon } from "@/components/icon";
import {
  ErrorView,
  LoadingView,
  MachineTranslatedBadge,
  OfflineHint,
  ShowingOriginalBadge,
} from "@/components/journey-ui";
import { KindBadge } from "@/components/kind-badge";
import { LanguageLink } from "@/components/language-link";
import { NotFoundView } from "@/components/not-found-view";
import { Picture } from "@/components/picture";
import { coverUri, PlacePhotos } from "@/components/place-photos";
import { PlaceSource } from "@/components/place-source";
import { Screen } from "@/components/screen";
import { SiteLinks } from "@/components/site-links";
import { PlaceOnMap } from "@/components/still-map";
import { getJourneyDataset } from "@/data/destination";
import { DRAWN_MAPS, KIND_DRAWINGS, spotOn } from "@/data/destination-art";
import { registry } from "@/generated/registry";
import { useDestination } from "@/hooks/use-destination";
import { useFavorites } from "@/hooks/use-favorites";
import { createT, isLocale, LOCALES } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";
import { linkTargetStyle } from "@/lib/link-target-style";
import {
  destinationOgImage,
  languageAlternates,
  ogAlternateLocales,
  ogLocale,
} from "@/lib/metadata";
import { nearby } from "@/lib/nearby";

/**
 * Place detail (task 02-9): /<locale>/places/<slug> — one static page per
 * locale x place. Unknown slug or locale renders the branded not-found.
 * Phase 03, task 5 cut-over: typography via @guia-la/ui variants, colors
 * via useTheme tokens (no template theme, no brand hex).
 */

type Params = Record<string, string | string[]>;

export function generateStaticParams(): Params[] {
  const dataset = getJourneyDataset();
  if (!dataset.ok) return [];
  const params: Params[] = [];
  for (const locale of LOCALES) {
    for (const place of dataset.value.places) {
      params.push({ locale, slug: place.slug });
    }
  }
  return params;
}

export function generateMetadata(_request: unknown, params: Params): Metadata {
  const rawLocale = String(params.locale);
  const slug = String(params.slug);
  if (!isLocale(rawLocale)) return {};
  const locale: Locale = rawLocale;

  const dataset = getJourneyDataset();
  if (!dataset.ok) return {};
  const place = dataset.value.places.find(
    (candidate) => candidate.slug === slug,
  );
  if (!place) return {};
  const { destination } = dataset.value;

  const content = resolveContent(place, locale, destination.defaultLocale);
  const t = createT(locale);
  const title = t("meta.placeTitle", {
    name: content.name,
    destination: destination.name,
  });
  return {
    title,
    description: t("meta.placeDescription", { summary: content.summary }),
    alternates: {
      // x-default is the destination's default-locale detail page (pt-BR
      // today) — the version content falls back to (PR #14 review).
      languages: languageAlternates(
        (l) => `/${l}/places/${slug}`,
        `/${destination.defaultLocale}/places/${slug}`,
      ),
    },
    openGraph: {
      title,
      description: content.summary,
      locale: ogLocale(locale),
      alternateLocale: ogAlternateLocales(locale),
      type: "website",
      images: [destinationOgImage],
    },
  };
}

export default function PlaceDetail() {
  const { locale, slug } = useLocalSearchParams<{
    locale: string;
    slug: string;
  }>();
  if (!isLocale(locale)) {
    return <NotFoundView />;
  }
  return (
    <LocaleProvider locale={locale}>
      <DetailContent slug={slug ?? ""} />
    </LocaleProvider>
  );
}

/** As wide as the page gets: on a computer it is the same column. */
const COLUMN = 480;

function DetailContent({ slug }: { slug: string }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language as Locale;
  const { tokens } = useTheme();
  const { state, retry } = useDestination();
  const destinationId = state.data?.destination.id ?? "";
  const { isFavorite, toggleFavorite } = useFavorites(destinationId);

  if (state.status === "loading") {
    return (
      <Screen>
        <OfflineHint visible={state.offline} />
        <LoadingView />
      </Screen>
    );
  }
  if (state.status === "error" && state.error) {
    return (
      <Screen>
        <OfflineHint visible={state.offline} />
        <ErrorView error={state.error} retry={retry} />
      </Screen>
    );
  }
  if (!state.data) {
    return <NotFoundView locale={locale} />;
  }

  const place = state.data.places.find((candidate) => candidate.slug === slug);
  if (!place) {
    return <NotFoundView locale={locale} />;
  }

  const { destination, categories } = state.data;
  const content = resolveContent(place, locale, destination.defaultLocale);
  const category = categories.find(
    (candidate) => candidate.id === place.category,
  );
  // verifiedAt is a calendar date (YYYY-MM-DD), not an instant: parse it as
  // local calendar fields so no timezone shifts it by a day.
  const [year, month, day] = place.verifiedAt.split("-").map(Number);
  const verified = new Intl.DateTimeFormat(locale, {
    dateStyle: "long",
  }).format(new Date(year, month - 1, day));

  const map = DRAWN_MAPS[destination.id];
  const { colors, radius, spacing } = tokens;
  const howTo = resolveNote(
    place.howToGetThere,
    locale,
    destination.defaultLocale,
  );
  const tips = resolveNote(place.tips, locale, destination.defaultLocale);
  const offers = place.offers ?? [];

  return (
    <Screen>
      <OfflineHint visible={state.offline} />
      {/* Bounded ScrollView (PR #15 CodeRabbit review): on small landscape
          screens or with enlarged text the page can exceed the viewport. */}
      <ScrollView testID="place-page">
        <View style={{ width: "100%", maxWidth: COLUMN, alignSelf: "center" }}>
          {coverUri(place) ? (
            <PlacePhotos
              place={place}
              defaultLocale={destination.defaultLocale}
            />
          ) : (
            <Picture
              source={KIND_DRAWINGS[place.category]}
              alt=""
              eager
              style={{
                width: "100%",
                height: "auto",
                aspectRatio: 4 / 3,
                borderBottomLeftRadius: radius.xl,
                borderBottomRightRadius: radius.xl,
              }}
            />
          )}
          <View
            style={{
              position: "absolute",
              top: spacing.lg,
              left: spacing.lg,
              right: spacing.lg,
              flexDirection: "row",
              justifyContent: "space-between",
            }}
          >
            <BackButton
              href={`/${locale}/places`}
              label={t("common.backToList")}
            />
            <LanguageLink locale={locale} />
          </View>
          <View style={{ gap: spacing.xl, padding: spacing.lg }}>
            <View style={{ gap: spacing.sm }}>
              {category ? (
                <KindBadge
                  category={place.category}
                  label={category.label[locale]}
                />
              ) : null}
              <Heading level={1}>{content.name}</Heading>
            </View>
            <View testID="section-about" style={{ gap: spacing.sm }}>
              <Heading level={2}>{t("places.about")}</Heading>
              <Text variant="body">{content.summary}</Text>
              {content.isFallback || content.machineTranslated ? (
                <View
                  style={{
                    flexDirection: "row",
                    // Both badges are visible at once on fallback+translated
                    // content; without wrapping the second is clipped on narrow
                    // screens or at large text.
                    flexWrap: "wrap",
                    gap: spacing.md,
                  }}
                >
                  {content.isFallback && (
                    <ShowingOriginalBadge locale={content.locale} />
                  )}
                  {content.machineTranslated && <MachineTranslatedBadge />}
                </View>
              ) : null}
            </View>
            {howTo ? (
              <View
                testID="section-how-to-get-there"
                style={{ gap: spacing.sm }}
              >
                <Heading level={2}>{t("places.howToGetThere")}</Heading>
                <Text variant="body">{howTo.text}</Text>
                {howTo.isFallback ? (
                  <ShowingOriginalBadge locale={howTo.locale} />
                ) : null}
              </View>
            ) : null}
            {offers.length > 0 ? (
              <View testID="section-offers" style={{ gap: spacing.sm }}>
                <Heading level={2}>{t("places.offers")}</Heading>
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    gap: spacing.sm,
                  }}
                >
                  {offers.map((offer) => (
                    <Chip key={offer} label={t(`offers.${offer}`)} />
                  ))}
                </View>
              </View>
            ) : null}
            {tips ? (
              <View testID="section-tips" style={{ gap: spacing.sm }}>
                <Heading level={2}>{t("places.tips")}</Heading>
                <Text variant="body">{tips.text}</Text>
                {tips.isFallback ? (
                  <ShowingOriginalBadge locale={tips.locale} />
                ) : null}
              </View>
            ) : null}
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                gap: spacing.sm,
              }}
            >
              <Link
                href={`/${locale}/widgets/places?place=${place.slug}` as Href}
                asChild
              >
                <Pressable
                  testID="see-on-map"
                  style={action(tokens, colors.bar)}
                >
                  <Icon name="map" color={colors.onBar} size={22} />
                  <Text variant="label" style={{ color: colors.onBar }}>
                    {t("places.onMap")}
                  </Text>
                </Pressable>
              </Link>
              <Pressable
                testID="directions"
                accessibilityRole="button"
                onPress={() =>
                  registry.places.openInMapsApp({
                    name: content.name,
                    location: place.location,
                  })
                }
                style={action(tokens, colors.highlight)}
              >
                <Icon name="go" color={colors.onHighlight} size={22} />
                <Text variant="label" style={{ color: colors.onHighlight }}>
                  {t("places.directions")}
                </Text>
              </Pressable>
              <FavoriteButton
                testID="place-favorite"
                variant="pill"
                placeName={content.name}
                saved={isFavorite(place.id)}
                onToggle={() => toggleFavorite(place.id)}
              />
            </View>
            {map && spotOn(map, place.location) ? (
              <View style={{ gap: spacing.md }}>
                <Heading level={2}>{t("places.where")}</Heading>
                <PlaceOnMap map={map} name={destination.name} place={place} />
                <Text variant="caption" style={{ color: colors.textMuted }}>
                  {t("home.mapCredit", { credit: map.credit })}
                </Text>
              </View>
            ) : null}
            <Nearby
              places={nearby(place, state.data.places)}
              locale={locale}
              defaultLocale={destination.defaultLocale}
            />
            <View
              style={{
                paddingTop: spacing.md,
                borderTopWidth: 1,
                borderTopColor: colors.border,
              }}
            >
              <Text variant="caption" style={{ color: colors.textMuted }}>
                {t("places.verifiedAt", { date: verified })}
              </Text>
              <PlaceSource place={place} />
              <Link href={`/${locale}/places`} asChild>
                <Pressable style={linkTargetStyle(tokens)}>
                  <Text variant="label" style={{ color: colors.primary }}>
                    {t("common.backToList")}
                  </Text>
                </Pressable>
              </Link>
              <SiteLinks
                locale={locale}
                placeName={content.name}
                contact={destination.contact}
              />
            </View>
          </View>
        </View>
      </ScrollView>
    </Screen>
  );
}

/** One of the two buttons under a place's text. */
const action = (
  tokens: ReturnType<typeof useTheme>["tokens"],
  backgroundColor: string,
) =>
  ({
    ...StyleSheet.flatten(linkTargetStyle(tokens)),
    flexGrow: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.lg,
    borderRadius: tokens.radius.full,
    backgroundColor,
  }) as const;

/** The places closest to this one, each with its picture. */
function Nearby({
  places,
  locale,
  defaultLocale,
}: {
  places: readonly Place[];
  locale: Locale;
  defaultLocale: Locale;
}) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const { radius, spacing } = tokens;
  if (places.length === 0) return null;
  return (
    <View testID="nearby" style={{ gap: spacing.md }}>
      <Heading level={2}>{t("places.nearby")}</Heading>
      <View style={{ flexDirection: "row", gap: spacing.md }}>
        {places.map((place) => (
          <Link
            key={place.id}
            href={`/${locale}/places/${place.slug}` as Href}
            asChild
          >
            <Pressable style={{ flex: 1, gap: spacing.xs }}>
              <Picture
                source={coverUri(place) ?? KIND_DRAWINGS[place.category]}
                alt=""
                style={{ width: "100%", height: 112, borderRadius: radius.lg }}
              />
              <Text variant="label">
                {resolveContent(place, locale, defaultLocale).name}
              </Text>
            </Pressable>
          </Link>
        ))}
      </View>
    </View>
  );
}
