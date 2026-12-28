import { Link, useLocalSearchParams, type Href } from "expo-router";
import type { Metadata } from "expo-router/server";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, View } from "react-native";

import {
  resolveContent,
  type Category,
  type DestinationData,
  type Locale,
  type Place,
} from "@guia-la/core";
import { Band, Heading, MIN_HIT_TARGET, Text, useTheme } from "@guia-la/ui";

import { DrawnMap } from "@/components/drawn-map";
import { Icon } from "@/components/icon";
import {
  EmptyView,
  ErrorView,
  LoadingView,
  MachineTranslatedBadge,
  OfflineHint,
  ShowingOriginalBadge,
} from "@/components/journey-ui";
import { LanguageLink } from "@/components/language-link";
import { NextBoats } from "@/components/next-boats";
import { NotFoundView } from "@/components/not-found-view";
import { Picture } from "@/components/picture";
import { coverUri } from "@/components/place-photos";
import { kindsOf } from "@/components/places-top";
import { RiverStrip } from "@/components/river-strip";
import { Screen } from "@/components/screen";
import { SiteLinks } from "@/components/site-links";
import { hasApi, readNextBoats, readTides } from "@/data/api";
import { getJourneyDataset } from "@/data/destination";
import { DRAWN_MAPS, KIND_DRAWINGS } from "@/data/destination-art";
import { useApiRead } from "@/hooks/use-api-read";
import { useDestination } from "@/hooks/use-destination";
import { useMoreBoats } from "@/hooks/use-more-boats";
import { useServerClock } from "@/hooks/use-server-clock";
import { createT, isLocale, LOCALES } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";
import { linkTargetStyle } from "@/lib/link-target-style";
import {
  destinationOgImage,
  languageAlternates,
  ogAlternateLocales,
  ogLocale,
} from "@/lib/metadata";
import { ranOut, riverStrip } from "@/lib/river-day";
import { useVisibleWidgets } from "@/lib/visible-widgets";

/**
 * Home (issue #219): /<locale>. What a visitor on the pier needs first: the
 * next boat, the rest of the day on the river, and where to go. The island's
 * drawing and the places are in the exported page; the times are read from
 * the API when it opens.
 */

type Params = Record<string, string | string[]>;

/** The drawings are made for a phone; a computer gets the same column. */
const COLUMN = 480;
const CARD = { width: 232, height: 172 };
const CARDS = 6;
/** The API's most: enough for the rest of a day both ways. */
const DEPARTURES = 20;

export function generateStaticParams(): Params[] {
  return LOCALES.map((locale) => ({ locale }));
}

export function generateMetadata(_request: unknown, params: Params): Metadata {
  const locale = String(params.locale);
  if (!isLocale(locale)) return {};
  const dataset = getJourneyDataset();
  if (!dataset.ok) return {};
  const names = { destination: dataset.value.destination.name };
  const t = createT(locale);
  const title = t("home.title", names);
  const description = t("home.description", names);
  return {
    title,
    description,
    alternates: { languages: languageAlternates((l) => `/${l}`, "/") },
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

export default function Home() {
  const { locale } = useLocalSearchParams<{ locale: string }>();
  if (!isLocale(locale)) return <NotFoundView />;
  return (
    <LocaleProvider locale={locale}>
      <HomeContent />
    </LocaleProvider>
  );
}

function HomeContent() {
  const { state, retry } = useDestination();
  return (
    <Screen>
      <OfflineHint visible={state.offline} />
      {state.status === "loading" && <LoadingView />}
      {state.status === "empty" && <EmptyView />}
      {state.status === "error" && state.error && (
        <ErrorView error={state.error} retry={retry} />
      )}
      {state.status === "loaded" && state.data && <Guide data={state.data} />}
    </Screen>
  );
}

function Guide({
  data: { destination, categories, places },
}: {
  data: DestinationData;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const locale = i18n.language as Locale;
  const widgets = useVisibleWidgets(destination.id);
  const map = DRAWN_MAPS[destination.id];
  const { spacing } = tokens;
  const credit = map && t("home.mapCredit", { credit: map.credit });
  return (
    <ScrollView testID="home">
      <View style={{ width: "100%", maxWidth: COLUMN, alignSelf: "center" }}>
        {map ? (
          <DrawnMap
            map={map}
            name={destination.name}
            places={places}
            defaultLocale={destination.defaultLocale}
          />
        ) : null}
        <View
          style={{
            ...(map && { position: "absolute", top: 0, left: 0, right: 0 }),
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            padding: spacing.lg,
          }}
        >
          <Heading level={1} style={map && { color: tokens.colors.bar }}>
            {destination.name}
          </Heading>
          <LanguageLink locale={locale} />
        </View>
        {"transport" in widgets ? (
          <River
            name={destination.name}
            timeZone={destination.timeZone}
            tides={"tides" in widgets}
          />
        ) : null}
        <ExploreKinds categories={categories} places={places} />
        <Starters places={places} defaultLocale={destination.defaultLocale} />
        <View style={{ gap: spacing.sm, padding: spacing.lg }}>
          {"places" in widgets ? (
            <TextLink
              href={`/${locale}/widgets/places`}
              label={t("home.openMap")}
            />
          ) : null}
          {credit ? (
            <Text variant="caption" style={{ color: tokens.colors.textMuted }}>
              {credit}
            </Text>
          ) : null}
          <SiteLinks locale={locale} />
        </View>
      </View>
    </ScrollView>
  );
}

/** The dark band: the next boats, and the strip of the hours ahead. */
function River({
  name,
  timeZone,
  tides,
}: {
  name: string;
  timeZone: string;
  tides: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const locale = i18n.language;
  // Null until the API has said what time it is: the times show without it,
  // and nothing is counted (SPEC.md 9).
  const { now, reads } = useServerClock(timeZone);
  const api = hasApi();
  const {
    state: boats,
    retry,
    refresh,
  } = useApiRead(
    `boats ${reads}`,
    api ? () => readNextBoats(DEPARTURES) : null,
  );
  // A timetable that is being corrected answers with no boats for a while.
  useMoreBoats(
    boats.status === "loaded" &&
      (!boats.data.data_available ||
        (now !== null && ranOut(boats.data.departures, now))),
    refresh,
  );
  // The tide is an extra here: without it the strip shows the boats alone,
  // and the tides page has its own error and retry.
  const { state: tide } = useApiRead(
    `tides ${reads}`,
    api && tides ? readTides : null,
  );
  const tideData =
    tide.status === "loaded" && tide.data.ok && tide.data.data.data_available
      ? tide.data.data
      : null;
  const strip =
    boats.status === "loaded" && now !== null
      ? riverStrip({
          now,
          timeZone: boats.data.timezone,
          from: name,
          departures: boats.data.departures,
          points: tideData?.points ?? [],
        })
      : null;
  const { onBar } = tokens.colors;
  const { spacing } = tokens;
  return (
    <Band testID="river" style={{ gap: spacing.lg, minHeight: 220 }}>
      {boats.status === "loading" ? (
        <Text variant="body" style={{ color: onBar }}>
          {t("home.boatsLoading")}
        </Text>
      ) : null}
      {boats.status === "error" ? (
        <View style={{ gap: spacing.sm }}>
          <Text variant="body" style={{ color: onBar }}>
            {t("home.boatsError")}
          </Text>
          {boats.error.kind === "unavailable" ? null : (
            <Pressable
              accessibilityRole="button"
              onPress={retry}
              style={linkTargetStyle(tokens)}
            >
              <Text
                variant="label"
                style={{ color: onBar, textDecorationLine: "underline" }}
              >
                {t("common.retry")}
              </Text>
            </Pressable>
          )}
        </View>
      ) : null}
      {boats.status === "loaded" ? (
        <NextBoats departures={boats.data.departures} now={now} from={name} />
      ) : null}
      {strip ? <RiverStrip strip={strip} /> : null}
      {strip && strip.tides.length > 0 && tideData?.table ? (
        <Text variant="caption" style={{ color: onBar }}>
          {t("home.tideNote", { station: tideData.table.station })}
        </Text>
      ) : null}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          columnGap: spacing.xl,
        }}
      >
        <TextLink
          href={`/${locale}/widgets/transport`}
          label={t("home.seeBoats")}
          color={onBar}
        />
        {tides ? (
          <TextLink
            href={`/${locale}/widgets/tides`}
            label={t("home.seeTides")}
            color={onBar}
          />
        ) : null}
      </View>
    </Band>
  );
}

function TextLink({
  href,
  label,
  color,
}: {
  href: string;
  label: string;
  color?: string;
}) {
  const { tokens } = useTheme();
  return (
    <Link href={href as Href} asChild>
      <Pressable style={linkTargetStyle(tokens)}>
        <Text
          variant="label"
          style={{
            color: color ?? tokens.colors.primary,
            textDecorationLine: "underline",
          }}
        >
          {label}
        </Text>
      </Pressable>
    </Link>
  );
}

/** A tile for each kind that has at least one place, opening the filtered list. */
function ExploreKinds({
  categories,
  places,
}: {
  categories: readonly Category[];
  places: readonly Place[];
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const locale = i18n.language as Locale;
  const { colors, radius, spacing } = tokens;
  const used = kindsOf({
    categories: [...categories],
    places: [...places],
  });
  if (used.length === 0) return null;
  const rows: Category[][] = [];
  for (let i = 0; i < used.length; i += 2) {
    rows.push(used.slice(i, i + 2));
  }
  return (
    <View
      testID="explore-kinds"
      style={{
        gap: spacing.md,
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.xl,
      }}
    >
      <Heading level={2}>{t("home.exploreKinds")}</Heading>
      <View style={{ gap: spacing.sm }}>
        {rows.map((row, rowIndex) => (
          <View
            key={rowIndex}
            style={{ flexDirection: "row", gap: spacing.sm }}
          >
            {row.map(({ id, label }) => {
              const kindColor = tokens.kinds[id];
              return (
                <Link
                  key={id}
                  href={
                    `/${locale}/places?kind=${encodeURIComponent(id)}` as Href
                  }
                  asChild
                >
                  <Pressable
                    testID={`kind-tile-${id}`}
                    style={{
                      flex: 1,
                      minHeight: MIN_HIT_TARGET,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: spacing.sm,
                      padding: spacing.sm,
                      borderRadius: radius.lg,
                      borderWidth: 1,
                      borderColor: colors.border,
                      backgroundColor: colors.surface,
                    }}
                  >
                    <View
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: radius.full,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: kindColor.background,
                      }}
                    >
                      <Icon name={id} color={kindColor.foreground} size={20} />
                    </View>
                    <Text
                      variant="label"
                      numberOfLines={2}
                      style={{ flex: 1, color: colors.text }}
                    >
                      {label[locale]}
                    </Text>
                  </Pressable>
                </Link>
              );
            })}
            {row.length === 1 ? <View style={{ flex: 1 }} /> : null}
          </View>
        ))}
      </View>
    </View>
  );
}

/** A first few places, the ones with a photo ahead of the others. */
function Starters({
  places,
  defaultLocale,
}: {
  places: readonly Place[];
  defaultLocale: Locale;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const locale = i18n.language as Locale;
  const { spacing } = tokens;
  const shown = [...places]
    .sort((a, b) => Number(!coverUri(a)) - Number(!coverUri(b)))
    .slice(0, CARDS);
  return (
    <View style={{ gap: spacing.md, paddingTop: spacing.xl }}>
      <Heading level={2} style={{ paddingHorizontal: spacing.lg }}>
        {t("home.start")}
      </Heading>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          gap: spacing.md,
          paddingHorizontal: spacing.lg,
        }}
      >
        {shown.map((place) => {
          const content = resolveContent(place, locale, defaultLocale);
          return (
            <Link
              key={place.id}
              href={`/${locale}/places/${place.slug}` as Href}
              asChild
            >
              <Pressable
                testID={`starter-${place.slug}`}
                style={{ width: CARD.width, gap: spacing.xs }}
              >
                <Picture
                  source={coverUri(place) ?? KIND_DRAWINGS[place.category]}

                  alt=""
                  style={{ ...CARD, borderRadius: tokens.radius.xl }}
                />
                <Text
                  variant="heading"
                  numberOfLines={2}
                  style={{ marginTop: spacing.xs }}
                >
                  {content.name}
                </Text>
                <Text
                  variant="bodySmall"
                  numberOfLines={2}
                  style={{ color: tokens.colors.textMuted }}
                >
                  {content.summary}
                </Text>
                <View
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    gap: spacing.xs,
                  }}
                >
                  {content.isFallback ? (
                    <ShowingOriginalBadge locale={content.locale} />
                  ) : null}
                  {content.machineTranslated ? (
                    <MachineTranslatedBadge />
                  ) : null}
                </View>
              </Pressable>
            </Link>
          );
        })}
      </ScrollView>
      <View style={{ paddingHorizontal: spacing.lg }}>
        <TextLink href={`/${locale}/places`} label={t("home.allPlaces")} />
      </View>
    </View>
  );
}
