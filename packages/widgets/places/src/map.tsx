import {
  externalMapLinks,
  openFreeMapLiberty,
  type BBox,
  type LatLng,
  type MapMarker,
  type MapViewProps,
} from "@guia-la/map";
import { Button, Heading, Text, useTheme } from "@guia-la/ui";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { Linking, Platform, ScrollView, View } from "react-native";

import { loadMap } from "./load-map";

type PlaceKindId = NonNullable<MapMarker["icon"]>;

export interface MapPlace {
  slug: string;
  name: string;
  category?: string;
  categoryId?: PlaceKindId;
  summary?: string;
  location: LatLng;
}

/** Close enough to tell a place from its neighbors. */
const FOCUS_ZOOM = 15;

/** How long the map's code may take, and then the first of the map. */
const PATIENCE_MS = 8_000;

export interface PlacesMapProps {
  places: readonly MapPlace[];
  center: LatLng;
  zoom: number;
  bounds: BBox;
  t: (key: string, options?: Record<string, string | number>) => string;
  onOpenPlace: (slug: string) => void;
  /** The top of the page, with its one h1. */
  header?: ReactNode;
  /** The place to open on, by its slug. */
  focus?: string;
  /** A drawn map of the same places, for when the street map can't be. */
  drawing?: ReactNode;
}

/** Hands the place to the visitor's own maps app; nothing is sent before. */
export function openInMapsApp(
  place: Pick<MapPlace, "name" | "location">,
): void {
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
  header,
  focus,
  drawing,
}: PlacesMapProps) {
  const { tokens } = useTheme();
  const [selected, setSelected] = useState<string>();
  const [tilesDown, setTilesDown] = useState(false);
  const [drew, setDrew] = useState(false);
  // Nothing but pins came: the tile host is down, or says nothing.
  const [blank, setBlank] = useState(false);
  // The map's own code didn't come.
  const [lost, setLost] = useState(false);
  // This device draws no map at all.
  const [noMap, setNoMap] = useState(false);
  // The static export and the first render hold no map: there is no canvas
  // to draw on until the page is open.
  const [MapView, setMapView] = useState<ComponentType<MapViewProps>>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    loadMap().then(
      (view) => current && setMapView(() => view),
      () => current && setLost(true),
    );
    return () => {
      current = false;
    };
  }, [attempt]);
  // A weak signal may never answer and never fail either.
  const loaded = MapView !== undefined;
  const waiting = !drew && !blank && !lost && !noMap;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(
      () => (loaded ? setBlank(true) : setLost(true)),
      PATIENCE_MS,
    );
    return () => clearTimeout(timer);
  }, [waiting, loaded]);
  // The address may name the place only once the page is open.
  useEffect(() => {
    if (focus !== undefined) setSelected(focus);
  }, [focus]);
  const focused = places.find(({ slug }) => slug === focus);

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

  if (noMap || lost || (blank && drawing)) {
    return (
      <ScrollView testID="places-map-list">
        {header}
        <View style={{ gap: tokens.spacing.lg, padding: tokens.spacing.lg }}>
          <Text accessibilityLiveRegion="polite">
            {t(
              noMap
                ? "widgets.places.mapUnavailable"
                : drawing
                  ? "widgets.places.mapDrawn"
                  : "widgets.places.mapNotLoaded",
            )}
          </Text>
          {noMap ? null : (
            <Button
              variant="secondary"
              label={t("widgets.places.mapRetry")}
              accessibilityLabel={t("widgets.places.mapRetry")}
              onPress={() => {
                setTilesDown(false);
                setDrew(false);
                setBlank(false);
                setLost(false);
                setAttempt((n) => n + 1);
              }}
            />
          )}
        </View>
        {drawing}
        <View style={{ gap: tokens.spacing.lg, padding: tokens.spacing.lg }}>
          {places.map((item) => (
            <View key={item.slug} style={{ gap: tokens.spacing.sm }}>
              <Heading level={2}>{item.name}</Heading>
              {actions(item)}
            </View>
          ))}
        </View>
      </ScrollView>
    );
  }

  return (
    // A chosen place's card may need more room than a small phone has left.
    <ScrollView testID="places-map" contentContainerStyle={{ flexGrow: 1 }}>
      {header}
      <View
        style={{
          paddingHorizontal: tokens.spacing.lg,
          paddingBottom: tokens.spacing.sm,
        }}
      >
        <Text
          variant="bodySmall"
          accessibilityLiveRegion="polite"
          style={{ color: tokens.colors.textMuted }}
        >
          {t(
            tilesDown || blank
              ? "widgets.places.mapOffline"
              : "widgets.places.mapHint",
          )}
        </Text>
      </View>
      <View
        role="region"
        aria-label={t("widgets.places.mapLabel", { count: places.length })}
        style={{
          flexGrow: 1,
          minHeight: 280,
          backgroundColor: tokens.colors.surface,
        }}
      >
        {MapView ? (
          <View style={{ position: "absolute", inset: 0 }}>
            <MapView
              mode="interactive"
              tiles={openFreeMapLiberty}
              center={focused?.location ?? center}
              zoom={focused ? FOCUS_ZOOM : zoom}
              bounds={bounds}
              markers={places.map(({ slug, name, location, categoryId }) => ({
                id: slug,
                position: location,
                label: name,
                ...(categoryId
                  ? {
                      color: tokens.kinds[categoryId].background,
                      icon: categoryId,
                    }
                  : {}),
              }))}
              selectedId={selected}
              onMarkerPress={setSelected}
              onTilesUnavailable={() => setTilesDown(true)}
              onMapDrawn={() => {
                setDrew(true);
                setBlank(false);
              }}
              onMapBlank={() => setBlank(true)}
              onMapUnavailable={() => setNoMap(true)}
            />
          </View>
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
            place.categoryId ? (
              <View
                style={{
                  alignSelf: "flex-start",
                  paddingHorizontal: tokens.spacing.sm,
                  paddingVertical: tokens.spacing.xs,
                  borderRadius: tokens.radius.full,
                  backgroundColor: tokens.kinds[place.categoryId].background,
                }}
              >
                <Text
                  variant="label"
                  style={{ color: tokens.kinds[place.categoryId].foreground }}
                >
                  {place.category}
                </Text>
              </View>
            ) : (
              <Text
                variant="bodySmall"
                style={{ color: tokens.colors.textMuted }}
              >
                {place.category}
              </Text>
            )
          ) : null}
          {place.summary ? <Text>{place.summary}</Text> : null}
          {actions(place)}
        </View>
      ) : null}
    </ScrollView>
  );
}
