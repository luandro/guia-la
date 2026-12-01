/** Only a caller-supplied label overrides the composed pressable row name. */
export type ListRowLabelInput = {
  accessibilityLabel?: string;
};

export function listRowPressableLabel({
  accessibilityLabel,
}: ListRowLabelInput): string | undefined {
  return accessibilityLabel || undefined;
}
