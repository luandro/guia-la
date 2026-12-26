import { Link } from "expo-router";
import type { Metadata } from "expo-router/server";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import { Heading, Text, ThemeProvider, useTheme } from "@guia-la/ui";

import { Screen } from "@/components/screen";
import { SiteLinks } from "@/components/site-links";
import type { DestinationKey } from "@/config/env";
import { getAppConfig } from "@/config/runtime";
import { fixtureFlagProvider, type WidgetFlags } from "@/data/flag-fixture";
import { registry } from "@/generated/registry";
import { createT, LOCALES } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";
import {
  browserDestinationStorage,
  destinationTheme,
  initialDestination,
  saveDestination,
  selectDestinationWidgets,
} from "@/lib/destination-switcher";
import { linkTargetStyle } from "@/lib/link-target-style";
import {
  destinationOgImage,
  languageAlternates,
  ogAlternateLocales,
  ogLocale,
} from "@/lib/metadata";
import { applyWidgetFlags } from "@/lib/widget-flags";

/**
 * Root (task 02-9): the locale entry page. Every published journey starts
 * at /<locale>/places; this page links each locale's list and carries the
 * reciprocal hreflang alternates for them (it is the cluster's x-default —
 * the language picker the list pages point at — so it declares none itself).
 *
 * Phase 03, task 5: colors and type come from @guia-la/ui tokens; no
 * template theme constant or brand hex remains in this screen.
 */

export function generateMetadata(): Metadata {
  const t = createT("en");
  return {
    title: t("meta.homeTitle"),
    description: t("meta.homeDescription"),
    alternates: {
      languages: languageAlternates((locale) => `/${locale}/places`, null),
    },
    openGraph: {
      title: t("meta.homeTitle"),
      description: t("meta.homeDescription"),
      locale: ogLocale("en"),
      alternateLocale: ogAlternateLocales("en"),
      type: "website",
      images: [destinationOgImage],
    },
  };
}

export default function LocaleIndex() {
  const { appVariant, destinationId } = getAppConfig();
  const showPicker = Platform.OS === "web" && appVariant === "flagship";
  const content = (
    <Content defaultDestination={destinationId} showPicker={showPicker} />
  );
  return (
    <LocaleProvider locale="en">
      {showPicker ? (
        <ThemeProvider initialPresetId={destinationId}>{content}</ThemeProvider>
      ) : (
        content
      )}
    </LocaleProvider>
  );
}

function subscribeToDestinationUrl(onChange: () => void) {
  if (Platform.OS !== "web") return () => {};
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}

function Content({
  defaultDestination,
  showPicker,
}: {
  defaultDestination: DestinationKey;
  showPicker: boolean;
}) {
  const { t } = useTranslation();
  const { tokens, setPreset } = useTheme();
  const browserDestination = useSyncExternalStore(
    subscribeToDestinationUrl,
    () =>
      showPicker
        ? initialDestination(browserDestinationStorage, window.location.search)
        : defaultDestination,
    () => defaultDestination,
  );
  const [chosenDestination, setChosenDestination] = useState<DestinationKey>();
  const destination = chosenDestination ?? browserDestination;
  const [loadedFlags, setLoadedFlags] = useState<{
    destination: DestinationKey;
    flags: WidgetFlags;
  }>();

  useEffect(() => {
    if (!showPicker) return;
    setPreset(destinationTheme(destination));
  }, [destination, showPicker, setPreset]);

  useEffect(() => {
    let cancelled = false;
    void fixtureFlagProvider.getFlags(destination).then(
      (flags) => {
        if (!cancelled) setLoadedFlags({ destination, flags });
      },
      (error: unknown) => {
        if (!cancelled) console.warn("Could not load widget flags:", error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [destination]);

  const destinationWidgets = showPicker
    ? selectDestinationWidgets(destination, registry)
    : registry;
  const visibleWidgets =
    loadedFlags?.destination === destination
      ? applyWidgetFlags(destinationWidgets, loadedFlags.flags)
      : destinationWidgets;

  function chooseDestination(selected: DestinationKey) {
    saveDestination(browserDestinationStorage, selected);
    const url = new URL(window.location.href);
    if (url.searchParams.has("d")) {
      url.searchParams.set("d", selected);
      window.history.replaceState(window.history.state, "", url);
    }
    setChosenDestination(selected);
    setPreset(destinationTheme(selected));
  }

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{
          gap: tokens.spacing.sm,
          padding: tokens.spacing.xl,
        }}
      >
        <Heading level={1}>{t("index.title")}</Heading>
        <Text>{t("index.subtitle")}</Text>
        {showPicker && (
          <View style={{ gap: tokens.spacing.sm }}>
            <Heading level={2}>{t("index.destinationPicker")}</Heading>
            {(["cotijuba", "serra"] as const).map((id) => (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityState={{ selected: destination === id }}
                onPress={() => chooseDestination(id)}
                style={linkTargetStyle(tokens)}
              >
                <Text style={{ color: tokens.colors.primary }}>
                  {t(`index.destinations.${id}`)}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
        <View
          style={{
            gap: tokens.spacing.sm,
            paddingTop: tokens.spacing.lg,
          }}
        >
          {LOCALES.map((locale) => (
            <Link key={locale} href={`/${locale}/places`} asChild>
              <Pressable style={linkTargetStyle(tokens)}>
                <Text variant="body" style={{ color: tokens.colors.primary }}>
                  {t(`locales.${locale}`)}
                </Text>
              </Pressable>
            </Link>
          ))}
        </View>
        <View
          style={{
            gap: tokens.spacing.sm,
            paddingTop: tokens.spacing.lg,
          }}
        >
          {Object.entries(visibleWidgets).map(([id, widget]) => (
            <Link key={id} href={`/en/widgets/${id}`} asChild>
              <Pressable style={linkTargetStyle(tokens)}>
                <Text variant="body" style={{ color: tokens.colors.primary }}>
                  {t(
                    widget.manifest.routes[0]?.titleKey ??
                      `widgets.${id}.title`,
                  )}
                </Text>
              </Pressable>
            </Link>
          ))}
        </View>
        <SiteLinks locale="en" />
      </ScrollView>
    </Screen>
  );
}
