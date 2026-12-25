import { Link, type Href } from "expo-router";
import { Platform, Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";

import type { Locale, Place, PlacePhoto } from "@guia-la/core";
import { Text, useTheme } from "@guia-la/ui";

import { linkTargetStyle } from "@/lib/link-target-style";

/**
 * Photos are files of the site (D-30 d), so only the website has them. The
 * phone apps show none until they are built with the site's address. That is
 * why plain img elements are enough here: they are in the exported page, and
 * the browser waits with the ones far down.
 */
function photosOf(place: Place): PlacePhoto[] {
  return Platform.OS === "web" ? (place.photos ?? []) : [];
}

/** Wide enough for a phone held sideways; a computer shows no giant photo. */
const PHOTO_WIDTH = 720;
const COVER_WIDTH = 480;

const photoPath = (photo: PlacePhoto) => `/photos/${photo.file}`;

/** The description in the visitor's language, else in one there is. */
function describe(photo: PlacePhoto, locale: Locale, defaultLocale: Locale) {
  const { alt } = photo;
  return alt[locale] ?? alt[defaultLocale] ?? Object.values(alt)[0] ?? "";
}

/** A place's photos, each with its description and who took it. */
export function PlacePhotos({
  place,
  defaultLocale,
}: {
  place: Place;
  defaultLocale: Locale;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const photos = photosOf(place);
  if (photos.length === 0) return null;
  return (
    <View testID="place-photos" style={{ gap: tokens.spacing.md }}>
      {photos.map((photo) => {
        const { credit, license, sourceUrl, width, height } = photo;
        const caption = t("places.photoCredit", { credit, license });
        return (
          <View key={photo.file} style={{ gap: tokens.spacing.xs }}>
            <img
              src={photoPath(photo)}
              alt={describe(photo, i18n.language as Locale, defaultLocale)}
              // Its room is kept before it arrives, so the text stays put.
              width={width}
              height={height}
              style={{
                width: "100%",
                maxWidth: Math.min(width, PHOTO_WIDTH),
                height: "auto",
                backgroundColor: tokens.colors.surface,
                borderRadius: tokens.radius.md,
              }}
            />
            {sourceUrl === undefined ? (
              <Text
                variant="caption"
                style={{ color: tokens.colors.textMuted }}
              >
                {caption}
              </Text>
            ) : (
              <Link href={sourceUrl as Href} asChild>
                <Pressable style={linkTargetStyle(tokens)}>
                  <Text
                    variant="caption"
                    style={{ color: tokens.colors.primary }}
                  >
                    {caption}
                  </Text>
                </Pressable>
              </Link>
            )}
          </View>
        );
      })}
    </View>
  );
}

/**
 * The first photo, above the place's name in the list. The name says what it
 * is, so a screen reader hears nothing extra.
 */
export function PlaceCover({ place }: { place: Place }) {
  const { tokens } = useTheme();
  const [cover] = photosOf(place);
  if (!cover) return null;
  return (
    <img
      src={photoPath(cover)}
      alt=""
      loading="lazy"
      width={cover.width}
      height={cover.height}
      style={{
        height: "auto",
        aspectRatio: "16 / 9",
        objectFit: "cover",
        backgroundColor: tokens.colors.surface,
        borderRadius: tokens.radius.md,
        margin: `${tokens.spacing.md}px ${tokens.spacing.lg}px 0`,
        maxWidth: COVER_WIDTH,
        width: `calc(100% - ${2 * tokens.spacing.lg}px)`,
      }}
    />
  );
}
