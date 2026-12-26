import { Link, useLocalSearchParams, type Href } from "expo-router";
import type { Metadata } from "expo-router/server";
import { Pressable, ScrollView, View } from "react-native";
import { useTranslation } from "react-i18next";

import type { Locale } from "@guia-la/core";
import { Heading, Text, useTheme } from "@guia-la/ui";

import { NotFoundView } from "@/components/not-found-view";
import { Screen } from "@/components/screen";
import { getJourneyDataset } from "@/data/destination";
import { createT, isLocale, LOCALES } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";
import { linkTargetStyle } from "@/lib/link-target-style";
import {
  destinationOgImage,
  languageAlternates,
  ogAlternateLocales,
  ogLocale,
} from "@/lib/metadata";

/**
 * Privacy and corrections (D-30 h): /<locale>/privacy. The words are the
 * owner's promise to visitors, so a change to them needs the owner's approval
 * and a new CHANGED_ON. Whoever answers for the site comes from its content.
 */
const CHANGED_ON = new Date(2026, 11, 25);

type Params = Record<string, string | string[]>;

export function generateStaticParams(): Params[] {
  return LOCALES.map((locale) => ({ locale }));
}

export function generateMetadata(_request: unknown, params: Params): Metadata {
  const locale = String(params.locale);
  const dataset = getJourneyDataset();
  if (!isLocale(locale) || !dataset.ok) return {};
  const { destination } = dataset.value;
  const t = createT(locale);
  const title = t("meta.placeTitle", {
    name: t("privacy.title"),
    destination: destination.name,
  });
  const description = t("privacy.description");
  return {
    title,
    description,
    alternates: {
      languages: languageAlternates(
        (l) => `/${l}/privacy`,
        `/${destination.defaultLocale}/privacy`,
      ),
    },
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

export default function Privacy() {
  const { locale } = useLocalSearchParams<{ locale: string }>();
  if (!isLocale(locale)) return <NotFoundView />;
  return (
    <LocaleProvider locale={locale}>
      <PrivacyContent />
    </LocaleProvider>
  );
}

function PrivacyContent() {
  const { t, i18n } = useTranslation();
  const locale = i18n.language as Locale;
  const { tokens } = useTheme();
  const dataset = getJourneyDataset();
  const contact = dataset.ok ? dataset.value.destination.contact : undefined;
  const section = (id: string) => (
    <View key={id} style={{ gap: tokens.spacing.xs }}>
      <Heading level={2}>{t(`privacy.sections.${id}.title`)}</Heading>
      <Text variant="body">
        {t(`privacy.sections.${id}.body`, { name: contact?.name })}
      </Text>
      {id === "corrections" && contact ? (
        <Link href={`mailto:${contact.email}` as Href} asChild>
          <Pressable style={linkTargetStyle(tokens)}>
            <Text variant="label" style={{ color: tokens.colors.primary }}>
              {t("privacy.write", { email: contact.email })}
            </Text>
          </Pressable>
        </Link>
      ) : null}
    </View>
  );
  return (
    <Screen>
      <ScrollView
        contentContainerStyle={{
          gap: tokens.spacing.lg,
          padding: tokens.spacing.xl,
        }}
      >
        <Heading level={1}>{t("privacy.title")}</Heading>
        {contact ? section("corrections") : null}
        {["notDone", "host", "map", "phone"].map(section)}
        {contact ? ["email", "people", "rights"].map(section) : null}
        <Text variant="caption" style={{ color: tokens.colors.textMuted }}>
          {t("privacy.changed", {
            date: new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(
              CHANGED_ON,
            ),
          })}
        </Text>
        <Link href={`/${locale}/places`} asChild>
          <Pressable style={linkTargetStyle(tokens)}>
            <Text variant="label" style={{ color: tokens.colors.primary }}>
              {t("common.backToList")}
            </Text>
          </Pressable>
        </Link>
      </ScrollView>
    </Screen>
  );
}
