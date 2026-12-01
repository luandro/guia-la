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
   * #19). Wrap it in a wrapping row if it holds several items. Non-text
   * content must label its own element.
   */
  below?: ReactNode;
  /** Label for an icon-only trailing slot; omit for visible text. */
  trailingAccessibilityLabel?: string;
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
        {below}
      </View>
      {trailing != null && trailingAccessibilityLabel ? (
        <View
          // Non-pressable rows are not accessibility elements, so on iOS
          // VoiceOver would skip an unfocusable labelled child (Fabric
          // defaults accessible to false). A pressable row composes the
          // label itself; keeping the wrapper non-accessible there avoids
          // a split Android focus stop.
          accessible={!onPress}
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

  // Native also composes labelled children: iOS RCTRecursiveAccessibilityLabel
  // (React/Fabric/Mounting/ComponentViews/View/RCTViewComponentView.mm:1502)
  // and Android getTalkbackDescription (ReactAndroid/src/main/java/com/facebook/
  // react/uimanager/ReactAccessibilityDelegate.kt:945). Leave the row unnamed
  // explicitly so visible below content remains in the composed name.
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
