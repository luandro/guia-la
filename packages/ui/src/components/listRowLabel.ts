/** Accessible name for a pressable row, with native icon-label composition. */
export type ListRowLabelInput = {
  os: string;
  title: string;
  description?: string;
  trailingAccessibilityLabel?: string;
  accessibilityLabel?: string;
};

export function listRowPressableLabel({
  os,
  title,
  description,
  trailingAccessibilityLabel,
  accessibilityLabel,
}: ListRowLabelInput): string | undefined {
  if (accessibilityLabel) return accessibilityLabel;
  if (os === "web" || !trailingAccessibilityLabel) return undefined;
  return [title, description, trailingAccessibilityLabel]
    .filter(Boolean)
    .join(" ");
}
