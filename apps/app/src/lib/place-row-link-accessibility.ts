import { placeRowAccessibilityLabel } from "./place-row-accessibility";

export function placeRowLinkAccessibilityLabel(
  platform: string,
  parts: Parameters<typeof placeRowAccessibilityLabel>[0],
): string | undefined {
  return platform === "web" ? undefined : placeRowAccessibilityLabel(parts);
}
