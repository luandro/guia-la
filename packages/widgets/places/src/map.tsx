import {
  externalMapLinks,
  openFreeMapLiberty,
  type BBox,
  type LatLng,
  type MapViewProps,
} from "@guia-la/map";
import { Button, Heading, Text, useTheme } from "@guia-la/ui";
import { lazy, Suspense, useEffect, useState } from "react";
import { Linking, Platform, ScrollView, View } from "react-native";

// The map library is about 300 kB compressed. It loads when this screen
// opens, so the rest of the guide stays quick on a slow connection.
const MapView = lazy(async () => {
  try {
    return { default: (await import("@guia-la/map/src/map")).MapView };
  } catch {
    // The signal dropped on the way: show the list of places instead.
    return { default: NoMapView };
  }
});

function NoMapView({ onMapUnavailable }: MapViewProps) {
  useEffect(() => onMapUnavailable?.(), [onMapUnavailable]);
  return null;
}

export interface MapPlace {
  slug: string;
  name: string;
  category?: string;
  location: LatLng;
}

export interface PlacesMapProps {
  places: readonly MapPlace[];
  center: LatLng;
  zoom: number;
  bounds: BBox;
  t: (key: string, options?: Record<string, string | number>) => string;
  onOpenPlace: (slug: string) => void;
}

/** Hands the place to the visitor's own maps app; nothing is sent before. */
function openInMapsApp(place: MapPlace): void {
  const links = externalMapLinks({
    position: place.location,
    label: place.name,
  });
  const url = Platform.select({
    ios: links.apple,
    android: links.geo,
    default: links.google,
  });
  void Linking.openURL(url).catch(() => {});
}

/**
 * Every place on one map. A pin opens a card with the place's name, so a
 * visitor can look around before leaving the map. Where no map can be drawn
 * the same places are listed instead, each with the same two actions.
 */
export function PlacesMap({
  places,
  center,
  zoom,
  bounds,
  t,
  onOpenPlace,
}: PlacesMapProps) {
  const { tokens } = useTheme();
  const [selected, setSelected] = useState<string>();
  const [tilesDown, setTilesDown] = useState(false);
  const [noMap, setNoMap] = useState(false);
  // The static export and the first render hold no map: there is no canvas
  // to draw on until the page is open.
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(true), []);

  const place = places.find(({ slug }) => slug === selected);
  const actions = (target: MapPlace) => (
    <View
      style={{ flexDirection: "row", flexWrap: "wrap", gap: tokens.spacing.sm }}
    >
      <Button
        label={t("widgets.places.open")}
        accessibilityLabel={`${t("widgets.places.open")}: ${target.name}`}
        onPress={() => onOpenPlace(target.slug)}
      />
      <Button
        variant="secondary"
        label={t("widgets.places.directions")}
        accessibilityLabel={`${t("widgets.places.directions")}: ${target.name}`}
        onPress={() => openInMapsApp(target)}
      />
    </View>
  );

  if (noMap) {
    return (
      <ScrollView
        testID="places-map-list"
        contentContainerStyle={{
          gap: tokens.spacing.lg,
          padding: tokens.spacing.lg,
        }}
      >
        <Heading level={1}>{t("widgets.places.mapTitle")}</Heading>
        <Text>{t("widgets.places.mapUnavailable")}</Text>
        {places.map((item) => (
          <View key={item.slug} style={{ gap: tokens.spacing.sm }}>
            <Heading level={2}>{item.name}</Heading>
            {actions(item)}
          </View>
        ))}
      </ScrollView>
    );
  }

  return (
    <View testID="places-map" style={{ flex: 1 }}>
      <View
        style={{
          gap: tokens.spacing.xs,
          paddingHorizontal: tokens.spacing.lg,
          paddingBottom: tokens.spacing.sm,
        }}
      >
        <Heading level={1}>{t("widgets.places.mapTitle")}</Heading>
        <Text
          variant="bodySmall"
          accessibilityLiveRegion="polite"
          style={{ color: tokens.colors.textMuted }}
        >
          {t(
            tilesDown ? "widgets.places.mapOffline" : "widgets.places.mapHint",
          )}
        </Text>
      </View>
      <View
        role="region"
        aria-label={t("widgets.places.mapLabel", { count: places.length })}
        style={{
          flex: 1,
          minHeight: 280,
          backgroundColor: tokens.colors.surface,
        }}
      >
        {open ? (
          <Suspense fallback={null}>
            <MapView
              mode="interactive"
              tiles={openFreeMapLiberty}
              center={center}
              zoom={zoom}
              bounds={bounds}
              markers={places.map(({ slug, name, location }) => ({
                id: slug,
                position: location,
                label: name,
              }))}
              selectedId={selected}
              onMarkerPress={setSelected}
              onTilesUnavailable={() => setTilesDown(true)}
              onMapUnavailable={() => setNoMap(true)}
            />
          </Suspense>
        ) : null}
      </View>
      {place ? (
        <View
          testID="places-map-card"
          accessibilityLiveRegion="polite"
          style={{
            gap: tokens.spacing.sm,
            padding: tokens.spacing.lg,
            backgroundColor: tokens.colors.background,
            borderTopWidth: 1,
            borderTopColor: tokens.colors.border,
          }}
        >
          <Heading level={2}>{place.name}</Heading>
          {place.category ? (
            <Text
              variant="bodySmall"
              style={{ color: tokens.colors.textMuted }}
            >
              {place.category}
            </Text>
          ) : null}
          {actions(place)}
        </View>
      ) : null}
    </View>
  );
}
