import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { useTheme } from "../theme/ThemeProvider";
import { MIN_HIT_TARGET } from "./hitSlop";
import { listRowPressableLabel } from "./listRowLabel";
import { Text } from "./Text";

/**
 * ListRow primitive (phase 03, task 5): one row of a list or directory —
 * title, optional description, optional trailing element (a Chip, a
 * chevron). Pressable rows are buttons with a 44pt minimum target and an
 * optional hairline separator; all metrics are tokens. Strings arrive
 * translated from the caller (D-14).
 */
export type ListRowProps = {
  title: string;
  description?: string;
  /** Right-side slot (chip, chevron, counter). */
  trailing?: ReactNode;
  /**
   * Content under the description, inside the title column (badges,
   * markers). It shares the title's width instead of competing with it,
   * so it cannot crowd out the title on a narrow screen (codex review on
   * #19). Wrap it in a wrapping row if it holds several items.
   */
  below?: ReactNode;
  /** Label for an icon-only trailing slot; omit for visible text. */
  trailingAccessibilityLabel?: string;
  /**
   * Label for non-text below content. Text below composes its own name and
   * needs no label; if supplied for text, the label must equal the visible text.
   */
  belowAccessibilityLabel?: string;
  onPress?: () => void;
  /** Draw the bottom hairline separator; default false. */
  separator?: boolean;
  /** Explicit row name; it must contain all visible text. */
  accessibilityLabel?: string;
  accessibilityHint?: string;
  testID?: string;
};

export function ListRow({
  title,
  description,
  trailing,
  below,
  trailingAccessibilityLabel,
  belowAccessibilityLabel,
  onPress,
  separator = false,
  accessibilityLabel,
  accessibilityHint,
  testID,
}: ListRowProps) {
  const { tokens } = useTheme();

  const base = [
    {
      alignItems: "center" as const,
      flexDirection: "row" as const,
      gap: tokens.spacing.md,
      minHeight: MIN_HIT_TARGET,
      paddingVertical: tokens.spacing.md,
      paddingHorizontal: tokens.spacing.lg,
    },
    separator
      ? {
          borderColor: tokens.colors.border,
          borderBottomWidth: 1,
        }
      : null,
  ];
  const content = (
    <>
      <View style={{ flex: 1, gap: tokens.spacing.xs }}>
        <Text variant="heading">{title}</Text>
        {description ? (
          <Text variant="bodySmall" style={{ color: tokens.colors.textMuted }}>
            {description}
          </Text>
        ) : null}
        {below != null && belowAccessibilityLabel !== undefined ? (
          <View
            accessibilityRole="image"
            accessibilityLabel={belowAccessibilityLabel}
          >
            {below}
          </View>
        ) : (
          below
        )}
      </View>
      {trailing != null && trailingAccessibilityLabel !== undefined ? (
        <View
          accessibilityRole="image"
          accessibilityLabel={trailingAccessibilityLabel}
        >
          {trailing}
        </View>
      ) : (
        trailing
      )}
    </>
  );

  if (!onPress) {
    return (
      <View style={base} testID={testID}>
        {content}
      </View>
    );
  }

  // With no caller label, the row name is composed from its children.
  const explicitLabel = listRowPressableLabel({ accessibilityLabel });

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={explicitLabel}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [...base, pressed ? { opacity: 0.8 } : null]}
    >
      {content}
    </Pressable>
  );
}
