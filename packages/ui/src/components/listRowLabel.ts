/** Pressable rows use the caller's label or compose their name from children. */
export type ListRowLabelInput = {
  /** Explicit row name; it must contain all visible text. */
  accessibilityLabel?: string;
  /** Slot labels belong to their wrappers, never to a constructed row name. */
  trailingAccessibilityLabel?: string;
  belowAccessibilityLabel?: string;
  title?: string;
  description?: string;
};

/** Return the caller's label, or undefined to compose the name from children. */
export function listRowPressableLabel({
  accessibilityLabel,
}: ListRowLabelInput): string | undefined {
  return accessibilityLabel;
}
