import { useLocalSearchParams, useRouter } from "expo-router";
import type { ComponentType, ReactNode } from "react";
import { View } from "react-native";

import { resolveContent, type CategoryId, type Locale } from "@guia-la/core";
import { Button, Text, useTheme } from "@guia-la/ui";

import {
  EmptyView,
  ErrorView,
  LoadingView,
  OfflineHint,
} from "@/components/journey-ui";
import { KindChips, kindsOf, PlacesTop } from "@/components/places-top";
import { Screen } from "@/components/screen";
import { StillMap } from "@/components/still-map";
import { getAppConfig } from "@/config/runtime";
import { DRAWN_MAPS } from "@/data/destination-art";
import { MAP_AREAS, type MapArea } from "@/data/map-area";
import { useDestination } from "@/hooks/use-destination";
import { useFavorites } from "@/hooks/use-favorites";
import {
  useClearPlaceFilters,
  useKind,
  useSavedFilter,
} from "@/hooks/use-kind";
import { LocaleProvider } from "@/i18n/provider";
import { filterActiveFavoriteIds } from "@/lib/favorites";

type Translate = (
  key: string,
  options?: Record<string, string | number>,
) => string;

/** The places widget as this host uses it (see local-services.tsx). */
export interface PlacesWidget {
  PlacesMap: ComponentType<
    MapArea & {
      places: readonly {
        slug: string;
        name: string;
        category?: string;
        categoryId?: CategoryId;
        summary?: string;
        location: { lat: number; lng: number };
      }[];
      t: Translate;
      onOpenPlace: (slug: string) => void;
      header?: ReactNode;
      focus?: string;
      drawing?: ReactNode;
    }
  >;
}

export interface PlacesHostProps {
  locale: Locale;
  t: Translate;
  widget: PlacesWidget;
}

/**
 * The map, the other view of the places list (issue #221): every place of the places list as a pin. It reads the same
 * bundled dataset as the list, so it needs no request of its own and the two
 * can never disagree.
 */
export default function PlacesHost(props: PlacesHostProps) {
  return (
    <LocaleProvider locale={props.locale}>
      <Screen testID="places-host">
        <HostBody {...props} />
      </Screen>
    </LocaleProvider>
  );
}

function HostBody({ locale, t, widget }: PlacesHostProps) {
  const router = useRouter();
  const { tokens } = useTheme();
  const { place } = useLocalSearchParams<{ place?: string }>();
  const [asked, pick] = useKind();
  const [savedOnly, setSavedOnly] = useSavedFilter();
  const clearFilters = useClearPlaceFilters();
  const { state, retry } = useDestination();
  const { destinationId } = getAppConfig();
  const { favoriteIds } = useFavorites(
    state.data?.destination.id ?? destinationId,
  );
  if (state.status === "loading") return <LoadingView />;
  if (state.status === "empty") return <EmptyView />;
  if (state.status === "error" && state.error) {
    return <ErrorView error={state.error} retry={retry} />;
  }
  if (!state.data) return null;
  const { destination, categories, places } = state.data;
  const activeFavoriteIds = new Set(
    filterActiveFavoriteIds(favoriteIds, new Set(places.map(({ id }) => id))),
  );
  const savedCount = activeFavoriteIds.size;
  const kind =
    kindsOf({ categories, places }).find(({ id }) => id === asked)?.id ?? null;
  const shown = places.filter(
    ({ id, category }) =>
      (kind === null || category === kind) &&
      (!savedOnly || activeFavoriteIds.has(id)),
  );
  const drawn = DRAWN_MAPS[destinationId];
  const emptyText =
    savedOnly && savedCount === 0
      ? t("places.noFavorites")
      : t("places.noMatch");
  return (
    <>
      <OfflineHint visible={state.offline} />
      <widget.PlacesMap
        {...MAP_AREAS[destinationId]}
        t={t}
        header={
          <>
            <PlacesTop
              title={t("widgets.places.mapTitle")}
              view="map"
              kind={kind}
              saved={savedOnly}
            />
            <KindChips
              categories={categories}
              places={places}
              kind={kind}
              onPick={pick}
              saved={savedOnly}
              savedCount={savedCount}
              onToggleSaved={() => setSavedOnly(!savedOnly)}
            />
            {savedOnly && shown.length === 0 ? (
              <View
                style={{
                  gap: tokens.spacing.sm,
                  paddingHorizontal: tokens.spacing.lg,
                  paddingBottom: tokens.spacing.md,
                }}
              >
                <Text
                  variant="bodySmall"
                  accessibilityLiveRegion="polite"
                  style={{ color: tokens.colors.textMuted }}
                >
                  {emptyText}
                </Text>
                <Button
                  variant="secondary"
                  label={t("places.clear")}
                  onPress={clearFilters}
                />
              </View>
            ) : null}
          </>
        }
        // Only a place of the guide, and only while its kind is shown.
        focus={shown.find(({ slug }) => slug === place)?.slug}
        drawing={
          drawn ? (
            <StillMap
              map={drawn}
              name={destination.name}
              places={shown}
              defaultLocale={destination.defaultLocale}
            />
          ) : undefined
        }
        places={shown.map((place) => {
          const { name, summary } = resolveContent(
            place,
            locale,
            destination.defaultLocale,
          );
          return {
            slug: place.slug,
            name,
            summary,
            category: categories.find(({ id }) => id === place.category)?.label[
              locale
            ],
            categoryId: place.category,
            location: place.location,
          };
        })}
        onOpenPlace={(slug) => router.push(`/${locale}/places/${slug}`)}
      />
    </>
  );
}
