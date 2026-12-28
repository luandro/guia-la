import { Link, type Href } from "expo-router";
import { useTranslation } from "react-i18next";
import { Platform, Pressable, View } from "react-native";

import { resolveContent, type Locale, type Place } from "@guia-la/core";
import { Heading, Text, useTheme } from "@guia-la/ui";

import { FavoriteButton } from "@/components/favorite-button";
import {
  MachineTranslatedBadge,
  ShowingOriginalBadge,
} from "@/components/journey-ui";
import { KindBadge } from "@/components/kind-badge";
import { Picture } from "@/components/picture";
import { coverUri } from "@/components/place-photos";
import { KIND_DRAWINGS } from "@/data/destination-art";
import { placeRowLinkAccessibilityLabel } from "@/lib/place-row-link-accessibility";

const LARGE = 260;
const SMALL = 96;

/**
 * A place in the list: one link, with its photo or the drawing of its kind,
 * and an optional favorite toggle as a sibling (never nested inside the link).
 * The first of a list is large and the others are strips. Text sits on a
 * plain color, never on the picture, so any photo leaves it readable.
 */
export function PlaceCard({
  place,
  defaultLocale,
  kind,
  large,
  saved = false,
  onToggleFavorite,
}: {
  place: Place;
  defaultLocale: Locale;
  /** The name of its kind, in the page's language. */
  kind: string | undefined;
  large: boolean;
  saved?: boolean;
  onToggleFavorite?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const { colors, spacing, radius } = tokens;
  const locale = i18n.language as Locale;
  const content = resolveContent(place, locale, defaultLocale);
  const markers = [
    ...(content.isFallback
      ? [t("common.showingOriginal", { locale: content.locale })]
      : []),
    ...(content.machineTranslated ? [t("common.machineTranslated")] : []),
  ];
  const picture = (
    <Picture
      source={coverUri(place) ?? KIND_DRAWINGS[place.category]}
      alt=""
      eager={large}
      style={
        large
          ? { width: "100%", height: LARGE }
          : { width: "34%", height: "100%", minHeight: SMALL }
      }
    />
  );
  return (
    <View
      style={{
        marginHorizontal: large ? 0 : spacing.sm,
        borderRadius: large ? radius.xl : radius.lg,
        overflow: "hidden",
        backgroundColor: colors.bar,
      }}
    >
      <Link href={`/${locale}/places/${place.slug}` as Href} asChild>
        <Pressable
          testID={`place-${place.slug}`}
          // On web the name is the text itself (WCAG 2.5.3); native reads
          // everything the card shows from one label.
          accessibilityLabel={placeRowLinkAccessibilityLabel(Platform.OS, {
            title: content.name,
            category: kind,
            markers: large ? [content.summary, ...markers] : markers,
          })}
          style={{
            flexDirection: large ? "column" : "row",
          }}
        >
          {large ? picture : null}
          <View
            style={{
              flex: large ? undefined : 1,
              justifyContent: "center",
              gap: spacing.xs,
              padding: spacing.lg,
            }}
          >
            <Heading level={large ? 2 : 3} style={{ color: colors.onBar }}>
              {content.name}
            </Heading>
            {kind ? <KindBadge category={place.category} label={kind} /> : null}
            {large ? (
              <Text variant="body" style={{ color: colors.onBar }}>
                {content.summary}
              </Text>
            ) : null}
            {markers.length > 0 ? (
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
                {content.machineTranslated ? <MachineTranslatedBadge /> : null}
              </View>
            ) : null}
          </View>
          {large ? null : picture}
        </Pressable>
      </Link>
      {onToggleFavorite ? (
        <View
          style={{
            position: "absolute",
            top: spacing.xs,
            right: spacing.xs,
          }}
        >
          <FavoriteButton
            testID={`favorite-${place.slug}`}
            placeName={content.name}
            saved={saved}
            onToggle={onToggleFavorite}
          />
        </View>
      ) : null}
    </View>
  );
}
