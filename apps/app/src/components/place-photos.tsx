import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
} from "react";
import { Link, type Href } from "expo-router";
import { Modal, Platform, Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import type { Locale, Place, PlacePhoto } from "@guia-la/core";
import {
  MIN_HIT_TARGET,
  Text,
  useTheme,
  hoverFeedback,
  insetRing,
  marks,
  onBarRing,
} from "@guia-la/ui";

import { useReducedMotion } from "@/hooks/use-reduced-motion";

/**
 * Photos are files of the site (D-30 d), so only the website has them. The
 * phone apps show none until they are built with the site's address. That is
 * why plain img elements are enough here: they are in the exported page, and
 * the browser waits with the ones far down.
 */
function photosOf(place: Place): PlacePhoto[] {
  return Platform.OS === "web" ? (place.photos ?? []) : [];
}

const photoPath = (photo: PlacePhoto) => `/photos/${photo.file}`;

/** Localized text in the visitor's language, else default, else first entry. */
function pickLocalized(
  text: Partial<Record<Locale, string>> | undefined,
  locale: Locale,
  defaultLocale: Locale,
): string | undefined {
  if (!text) return undefined;
  return text[locale] ?? text[defaultLocale] ?? Object.values(text)[0];
}

/** The description in the visitor's language, else in one there is. */
function describe(photo: PlacePhoto, locale: Locale, defaultLocale: Locale) {
  return pickLocalized(photo.alt, locale, defaultLocale) ?? "";
}

type FocusableRef = ComponentRef<typeof Pressable>;

/** Focus a web element or native ref when supported. */
function focusNode(node: FocusableRef | null | undefined) {
  (node as unknown as { focus?: () => void } | null | undefined)?.focus?.();
}

/** The address of a place's first photo, or null when it has none here. */
export function coverUri(place: Place): string | null {
  const [cover] = photosOf(place);
  return cover ? photoPath(cover) : null;
}

/** Width over height of the photo at the top of a place's page. */
const TOP_RATIO = 1.05;

/**
 * A place's photos at the top of its page, side by side: a swipe shows the
 * next one. Each has its description, optional caption, author credit, and
 * opens in an accessible lightbox on demand.
 */
export function PlacePhotos({
  place,
  defaultLocale,
  offline = false,
}: {
  place: Place;
  defaultLocale: Locale;
  offline?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { tokens } = useTheme();
  const { colors, radius, spacing } = tokens;
  const reducedMotion = useReducedMotion();
  const photos = photosOf(place);
  const locale = i18n.language as Locale;

  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const triggerRefs = useRef<(FocusableRef | null)[]>([]);
  const closeButtonRef = useRef<FocusableRef | null>(null);
  const lastOpenedIndex = useRef<number | null>(null);
  const wasOpen = useRef(false);

  const openPhoto = useCallback((index: number) => {
    lastOpenedIndex.current = index;
    setOpenIndex(index);
  }, []);

  const closeLightbox = useCallback(() => {
    setOpenIndex(null);
  }, []);

  const stepPhoto = useCallback(
    (delta: number) => {
      if (photos.length <= 1) return;
      setOpenIndex((current) => {
        if (current === null) return null;
        return (current + delta + photos.length) % photos.length;
      });
    },
    [photos.length],
  );

  useEffect(() => {
    if (openIndex !== null) {
      if (!wasOpen.current) {
        wasOpen.current = true;
        focusNode(closeButtonRef.current);
      }
      return;
    }
    if (wasOpen.current) {
      wasOpen.current = false;
      const returnIndex = lastOpenedIndex.current;
      if (returnIndex !== null) {
        focusNode(triggerRefs.current[returnIndex]);
      }
    }
  }, [openIndex]);

  useEffect(() => {
    if (
      openIndex === null ||
      Platform.OS !== "web" ||
      typeof window === "undefined"
    ) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeLightbox();
      } else if (event.key === "ArrowRight" && photos.length > 1) {
        event.preventDefault();
        stepPhoto(1);
      } else if (event.key === "ArrowLeft" && photos.length > 1) {
        event.preventDefault();
        stepPhoto(-1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openIndex, photos.length, closeLightbox, stepPhoto]);

  if (photos.length === 0) return null;

  const pill = {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
  };
  const controlButton = {
    minWidth: MIN_HIT_TARGET,
    minHeight: MIN_HIT_TARGET,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    backgroundColor: colors.surface,
  };

  const activePhoto = openIndex === null ? undefined : photos[openIndex];
  const activeAlt = activePhoto
    ? describe(activePhoto, locale, defaultLocale)
    : "";
  const activeCaption = activePhoto
    ? pickLocalized(activePhoto.caption, locale, defaultLocale)
    : undefined;
  const animationType = reducedMotion ? "none" : "fade";

  return (
    <>
      <ScrollView
        testID="place-photos"
        horizontal
        // On the web this wraps each photo in a box of its own, which takes its
        // width from the photo's file. The styles here snap without that box.
        pagingEnabled={Platform.OS !== "web"}
        showsHorizontalScrollIndicator={false}
        // A page is as wide as the strip, however large its photo is.
        contentContainerStyle={
          Platform.OS === "web" ? { width: "100%" } : undefined
        }
        // The arrow keys move a strip that has the focus.
        {...(photos.length > 1 ? { tabIndex: 0 as const } : {})}
        {...(Platform.OS === "web"
          ? ({
              dataSet: { reducedMotion: reducedMotion ? "true" : "false" },
            } as object)
          : {})}
        style={{
          backgroundColor: colors.surface,
          borderBottomLeftRadius: radius.xl,
          borderBottomRightRadius: radius.xl,
          ...(Platform.OS === "web"
            ? ({
                scrollBehavior: reducedMotion ? "auto" : "smooth",
                scrollSnapType: "x mandatory",
              } as object)
            : {}),
        }}
      >
        {photos.map((photo, index) => {
          const { credit, license, sourceUrl, width, height } = photo;
          const alt = describe(photo, locale, defaultLocale);
          const photoCaption = pickLocalized(
            photo.caption,
            locale,
            defaultLocale,
          );
          const creditText = (
            <Text variant="caption" style={{ color: colors.onBar }}>
              {t("places.photoCredit", { credit, license })}
            </Text>
          );
          return (
            <View
              key={photo.file}
              style={{
                width: "100%",
                flexShrink: 0,
                ...(Platform.OS === "web"
                  ? ({ scrollSnapAlign: "start" } as object)
                  : {}),
              }}
            >
              <View>
                <Pressable
                  ref={(node) => {
                    triggerRefs.current[index] = node;
                  }}
                  testID={`place-photo-open-${index}`}
                  {...marks(insetRing, hoverFeedback("card"))}
                  accessibilityRole="button"
                  accessibilityLabel={t("places.photoOpen", { alt })}
                  onPress={() => openPhoto(index)}
                  style={{ width: "100%" }}
                >
                  <img
                    src={photoPath(photo)}
                    alt={alt}
                    loading={index === 0 ? "eager" : "lazy"}
                    // Its room is kept before it arrives, so the text stays put.
                    width={width}
                    height={height}
                    style={{
                      display: "block",
                      width: "100%",
                      height: "auto",
                      aspectRatio: TOP_RATIO,
                      objectFit: "cover",
                    }}
                  />
                </Pressable>
                <View
                  style={{
                    position: "absolute",
                    left: spacing.lg,
                    right: spacing.lg,
                    bottom: spacing.md,
                    flexDirection: "row",
                    alignItems: "flex-end",
                    justifyContent: "space-between",
                    gap: spacing.sm,
                    pointerEvents: "box-none",
                  }}
                >
                  {sourceUrl === undefined ? (
                    <View
                      style={{
                        ...pill,
                        flexShrink: 1,
                        backgroundColor: colors.bar,
                      }}
                    >
                      {creditText}
                    </View>
                  ) : (
                    <Link href={sourceUrl as Href} asChild>
                      <Pressable
                        {...hoverFeedback("link")}
                        style={{
                          ...pill,
                          flexShrink: 1,
                          minHeight: MIN_HIT_TARGET,
                          justifyContent: "center",
                          backgroundColor: colors.bar,
                        }}
                      >
                        {creditText}
                      </Pressable>
                    </Link>
                  )}
                  {photos.length > 1 ? (
                    <View style={{ ...pill, backgroundColor: colors.onBar }}>
                      <Text variant="caption" style={{ color: colors.bar }}>
                        {t("places.photoOf", {
                          n: index + 1,
                          total: photos.length,
                        })}
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
              {photoCaption ? (
                <View
                  style={{
                    paddingHorizontal: spacing.lg,
                    paddingVertical: spacing.sm,
                  }}
                >
                  <Text
                    testID={`place-photo-caption-${index}`}
                    variant="bodySmall"
                    style={{ color: colors.text }}
                  >
                    {photoCaption}
                  </Text>
                </View>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
      {activePhoto && openIndex !== null ? (
        <Modal
          visible
          transparent
          animationType={animationType}
          onRequestClose={closeLightbox}
        >
          <View
            testID="place-photo-lightbox"
            role="dialog"
            aria-modal
            aria-label={t("places.photoDialog")}
            {...marks(
              onBarRing,
              Platform.OS === "web" ? { dataSet: { animationType } } : {},
            )}
            style={{
              flex: 1,
              minHeight: 0,
              backgroundColor: colors.bar,
              padding: spacing.lg,
              justifyContent: "space-between",
              gap: spacing.md,
              ...(Platform.OS === "web"
                ? ({ maxHeight: "100vh", overflow: "hidden" } as object)
                : {}),
            }}
          >
            <View
              style={{
                flexShrink: 0,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: spacing.sm,
              }}
            >
              {photos.length > 1 ? (
                <Text variant="label" style={{ color: colors.onBar }}>
                  {t("places.photoOf", {
                    n: openIndex + 1,
                    total: photos.length,
                  })}
                </Text>
              ) : (
                <View />
              )}
              <Pressable
                ref={closeButtonRef}
                testID="place-photo-close"
                {...hoverFeedback("card")}
                accessibilityRole="button"
                accessibilityLabel={t("places.photoClose")}
                onPress={closeLightbox}
                style={controlButton}
              >
                <Text variant="label" style={{ color: colors.text }}>
                  {t("places.photoClose")}
                </Text>
              </Pressable>
            </View>

            <View
              testID="place-photo-lightbox-content"
              style={{
                flex: 1,
                minHeight: 0,
                width: "100%",
                alignItems: "center",
                justifyContent: "center",
                gap: spacing.md,
                ...(Platform.OS === "web"
                  ? ({ overflowY: "auto" } as object)
                  : {}),
              }}
            >
              <img
                data-testid="place-photo-lightbox-image"
                src={photoPath(activePhoto)}
                alt={activeAlt}
                width={activePhoto.width}
                height={activePhoto.height}
                loading="eager"
                style={{
                  display: "block",
                  flexShrink: 1,
                  minHeight: "0px",
                  maxWidth: "100%",
                  maxHeight: "100%",
                  width: "auto",
                  height: "auto",
                  objectFit: "contain",
                  borderRadius: radius.md,
                }}
              />
              {activeCaption ? (
                <Text
                  testID="place-photo-lightbox-caption"
                  variant="body"
                  style={{
                    color: colors.onBar,
                    textAlign: "center",
                    flexShrink: 0,
                  }}
                >
                  {activeCaption}
                </Text>
              ) : null}
              {offline ? (
                <Text
                  testID="place-photo-offline-note"
                  variant="caption"
                  style={{
                    color: colors.onBar,
                    textAlign: "center",
                    flexShrink: 0,
                  }}
                >
                  {t("places.photoOfflineNote")}
                </Text>
              ) : null}
            </View>

            <View
              style={{
                flexShrink: 0,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: spacing.sm,
              }}
            >
              {activePhoto.sourceUrl === undefined ? (
                <Text
                  variant="caption"
                  style={{ color: colors.onBar, flexShrink: 1 }}
                >
                  {t("places.photoCredit", {
                    credit: activePhoto.credit,
                    license: activePhoto.license,
                  })}
                </Text>
              ) : (
                <Link href={activePhoto.sourceUrl as Href} asChild>
                  <Pressable
                    {...hoverFeedback("link")}
                    style={{
                      minHeight: MIN_HIT_TARGET,
                      justifyContent: "center",
                      flexShrink: 1,
                    }}
                  >
                    <Text variant="caption" style={{ color: colors.onBar }}>
                      {t("places.photoCredit", {
                        credit: activePhoto.credit,
                        license: activePhoto.license,
                      })}
                    </Text>
                  </Pressable>
                </Link>
              )}
              {photos.length > 1 ? (
                <View style={{ flexDirection: "row", gap: spacing.sm }}>
                  <Pressable
                    testID="place-photo-prev"
                    {...hoverFeedback("card")}
                    accessibilityRole="button"
                    accessibilityLabel={t("places.photoPrev")}
                    onPress={() => stepPhoto(-1)}
                    style={controlButton}
                  >
                    <Text variant="label" style={{ color: colors.text }}>
                      {t("places.photoPrev")}
                    </Text>
                  </Pressable>
                  <Pressable
                    testID="place-photo-next"
                    {...hoverFeedback("card")}
                    accessibilityRole="button"
                    accessibilityLabel={t("places.photoNext")}
                    onPress={() => stepPhoto(1)}
                    style={controlButton}
                  >
                    <Text variant="label" style={{ color: colors.text }}>
                      {t("places.photoNext")}
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}
