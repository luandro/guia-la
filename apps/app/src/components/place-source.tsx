import { Link, type Href } from "expo-router";
import { Pressable } from "react-native";
import { useTranslation } from "react-i18next";

import type { Place } from "@guia-la/core";
import { Text, useTheme } from "@guia-la/ui";

import { linkTargetStyle } from "@/lib/link-target-style";

/** Who a checked place's information comes from, and on what terms. */
export function PlaceSource({ place }: { place: Place }) {
  const { t } = useTranslation();
  const { tokens } = useTheme();
  const { source, sourceUrl, license } = place;
  // A fixture has neither (placeSchema).
  if (sourceUrl === undefined || license === undefined) return null;
  return (
    <Link href={sourceUrl as Href} asChild>
      <Pressable style={linkTargetStyle(tokens)}>
        <Text variant="caption" style={{ color: tokens.colors.primary }}>
          {t("places.source", { source, license })}
        </Text>
      </Pressable>
    </Link>
  );
}
