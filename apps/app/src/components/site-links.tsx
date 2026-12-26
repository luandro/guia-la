import { Link, type Href } from "expo-router";
import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";

import type { Locale, SiteContact } from "@guia-la/core";
import { Text, useTheme } from "@guia-la/ui";

import { linkTargetStyle } from "@/lib/link-target-style";

/**
 * The links at the end of a page: privacy and corrections, and on a place's
 * page a mistake report that already names the place.
 */
export function SiteLinks({
  locale,
  placeName,
  contact,
}: {
  locale: Locale;
  placeName?: string;
  contact?: SiteContact;
}) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const link = (href: string, label: string) => (
    <Link href={href as Href} asChild>
      <Pressable style={linkTargetStyle(tokens)}>
        <Text variant="caption" style={{ color: tokens.colors.primary }}>
          {label}
        </Text>
      </Pressable>
    </Link>
  );
  return (
    <View style={{ gap: tokens.spacing.xs }}>
      {placeName !== undefined && contact !== undefined
        ? link(
            `mailto:${contact.email}?subject=${encodeURIComponent(
              t("privacy.reportSubject", { name: placeName }),
            )}`,
            t("privacy.reportPage"),
          )
        : null}
      {link(`/${locale}/privacy`, t("privacy.title"))}
    </View>
  );
}
