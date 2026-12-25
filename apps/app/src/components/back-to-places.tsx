import { Link } from "expo-router";
import { Pressable } from "react-native";

import type { Locale } from "@guia-la/core";
import { Text, useTheme } from "@guia-la/ui";

import { linkTargetStyle } from "@/lib/link-target-style";

/**
 * The way back to the places list from a widget's screen. The stack header
 * is hidden (src/app/_layout.tsx) and an iPhone has no back button, so a
 * screen without this link can only be left with a gesture nothing shows.
 */
export function BackToPlaces({
  locale,
  t,
}: {
  locale: Locale;
  t: (key: string) => string;
}) {
  const { tokens } = useTheme();
  return (
    <Link href={`/${locale}/places`} asChild>
      <Pressable
        testID="back-to-places"
        style={[
          linkTargetStyle(tokens),
          { paddingHorizontal: tokens.spacing.lg },
        ]}
      >
        <Text variant="label" style={{ color: tokens.colors.primary }}>
          {t("common.backToList")}
        </Text>
      </Pressable>
    </Link>
  );
}
