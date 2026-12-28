import { Link, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { resolveContent, type Locale, type Place } from "@guia-la/core";
import { MIN_HIT_TARGET, Text, useTheme } from "@guia-la/ui";

import { Icon } from "@/components/icon";
import { Picture } from "@/components/picture";
import { spotOn, type DrawnMap } from "@/data/destination-art";

const DOT = 32;
/** A dot by the edge moves in this far: half a dot on a 320 px screen. */
const EDGE = 0.05;

/**
 * The drawn map with a dot for each place on it (D-30 e): what stands in for
 * the street map when that can't load. It is one of the app's own files, so
 * it is there without a signal. Two places close to each other may cover each
 * other here, so a list of them always goes with it.
 */
export function StillMap({
  map,
  name,
  places,
  defaultLocale,
}: {
  map: DrawnMap;
  /** The destination's name. */
  name: string;
  places: readonly Place[];
  defaultLocale: Locale;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const { colors, radius, spacing } = tokens;
  const locale = i18n.language as Locale;
  return (
    <View testID="still-map" style={{ width: "100%" }}>
      <View style={{ width: "100%", aspectRatio: map.ratio }}>
        <Picture
          source={map.drawing}
          alt={t("home.map", { destination: name })}
          eager
          style={{ position: "absolute", width: "100%", height: "100%" }}
        />
        {places.map((place) => {
          const spot = spotOn(map, place.location);
          if (!spot) return null;
          return (
            <Link
              key={place.id}
              href={`/${locale}/places/${place.slug}` as Href}
              asChild
            >
              <Pressable
                testID={`dot-${place.slug}`}
                accessibilityLabel={
                  resolveContent(place, locale, defaultLocale).name
                }
                style={{
                  position: "absolute",
                  left: `${Math.min(1 - EDGE, Math.max(EDGE, spot.x)) * 100}%`,
                  top: `${spot.y * 100}%`,
                  width: MIN_HIT_TARGET,
                  height: MIN_HIT_TARGET,
                  marginLeft: -MIN_HIT_TARGET / 2,
                  marginTop: -MIN_HIT_TARGET / 2,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <View
                  style={{
                    width: DOT,
                    height: DOT,
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: radius.full,
                    borderWidth: 2,
                    borderColor: colors.onBar,
                    backgroundColor: tokens.kinds[place.category].background,
                  }}
                >
                  <Icon
                    name={place.category}
                    color={tokens.kinds[place.category].foreground}
                    size={18}
                  />
                </View>
              </Pressable>
            </Link>
          );
        })}
      </View>
      <Text
        variant="caption"
        style={{
          color: colors.textMuted,
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.sm,
        }}
      >
        {t("home.mapCredit", { credit: map.credit })}
      </Text>
    </View>
  );
}

/** Where the window of a close-up may sit, so it stays on the drawing. */
const MIDDLE = 0.23;
const WINDOW = 200;

/** The part of the drawn map around one place, with the place marked. */
export function PlaceOnMap({
  map,
  name,
  place,
}: {
  map: DrawnMap;
  name: string;
  place: Place;
}) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const { colors, radius } = tokens;
  const spot = spotOn(map, place.location);
  if (!spot) return null;
  const middle = Math.min(1 - MIDDLE, Math.max(MIDDLE, spot.y));
  return (
    <View
      testID="place-on-map"
      style={{ height: WINDOW, borderRadius: radius.xl, overflow: "hidden" }}
    >
      <View
        style={{
          width: "100%",
          aspectRatio: map.ratio,
          // Margins count in parts of the width, as the drawing's height does.
          marginTop: `${(-middle / map.ratio) * 100}%`,
          top: WINDOW / 2,
        }}
      >
        <Picture
          source={map.drawing}
          alt={t("home.map", { destination: name })}
          style={{ position: "absolute", width: "100%", height: "100%" }}
        />
        <View
          style={{
            position: "absolute",
            left: `${spot.x * 100}%`,
            top: `${spot.y * 100}%`,
            width: DOT,
            height: DOT,
            marginLeft: -DOT / 2,
            marginTop: -DOT / 2,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: radius.full,
            borderWidth: 2,
            borderColor: colors.onBar,
            backgroundColor: tokens.kinds[place.category].background,
          }}
        >
          <Icon
            name={place.category}
            color={tokens.kinds[place.category].foreground}
            size={18}
          />
        </View>
      </View>
    </View>
  );
}
