import { View } from "react-native";

import type { CategoryId } from "@guia-la/core";
import { Text, useTheme } from "@guia-la/ui";

import { Icon } from "@/components/icon";

/**
 * The shared badge for a place's kind (issue #220): always icon + color + text
 * label together, so color is never the only sign of a kind.
 */
export function KindBadge({
  category,
  label,
}: {
  category: CategoryId;
  label: string;
}) {
  const { tokens } = useTheme();
  const { background, foreground } = tokens.kinds[category];
  return (
    <View
      testID={`kind-badge-${category}`}
      style={{
        alignSelf: "flex-start",
        flexDirection: "row",
        alignItems: "center",
        gap: tokens.spacing.xs,
        paddingHorizontal: tokens.spacing.sm,
        paddingVertical: tokens.spacing.xs,
        borderRadius: tokens.radius.full,
        backgroundColor: background,
      }}
    >
      <Icon name={category} color={foreground} size={16} />
      <Text variant="label" style={{ color: foreground }}>
        {label}
      </Text>
    </View>
  );
}
