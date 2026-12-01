/**
 * Legacy comma-joined label used by existing app callers. ListRow itself uses
 * listRowPressableLabel: prefer its default child-composed name, or that helper
 * when reproducing ListRow's explicit icon-only trailing label behavior.
 */
export type ListRowAccessibilityLabelInput = {
  title: string;
  description?: string;
  /** Accessibility text for the trailing element (e.g. the Chip's tone). */
  trailingAccessibilityLabel?: string;
  /** Caller-provided label; when set, it wins over the composed default. */
  accessibilityLabel?: string;
};

export function listRowAccessibilityLabel({
  title,
  description,
  trailingAccessibilityLabel,
  accessibilityLabel,
}: ListRowAccessibilityLabelInput): string {
  if (accessibilityLabel) return accessibilityLabel;
  return [title, description, trailingAccessibilityLabel]
    .filter((part) => Boolean(part))
    .join(", ");
}
