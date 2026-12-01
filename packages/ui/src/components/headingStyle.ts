/**
 * Heading typography/semantics decoupling (PR #20 review, findings on
 * EmptyState.tsx:36, ErrorState.tsx:37 and journey-ui.tsx:58).
 *
 * `Heading`'s `level` used to pick both the document semantics *and* the
 * visual size (`headingVariantForLevel`: 1 = display, 2 = title, 3 =
 * heading). That coupling meant a pure a11y fix — "a page's only heading
 * is an h1" — silently changed how the component looked: an EmptyState
 * title moved from the compact `heading` style to `display`, the largest
 * in the scale, without owner sign-off (phase-03.md gives visual sign-off
 * to the owner).
 *
 * The two axes are therefore separate now:
 * - `level` sets the aria-level (h1/h2/h3), and supplies the visual
 *   size when `size` is omitted;
 * - `size` carries the visual size (1-3), independent of the level when
 *   given; omitted, it follows the level, so callers that never opted in
 *   (page titles) keep the pre-#20 look.
 *
 * `headingStyleFor(level, size)` is the one place the pair is resolved —
 * a pure function: an explicit size is independent of the level, and size
 * never changes semantics.
 */

import type { HeadingLevel } from "./textStyles";
import type { TextVariant } from "./textStyles";

/** The resolved visual + semantic pair `Heading` renders. */
export type HeadingStyle = {
  /** Visual typography role (display / title / heading). */
  variant: TextVariant;
  /** Semantic heading level, exported as the web aria-level. */
  level: HeadingLevel;
};

/**
 * Resolve a heading's semantics and its typography independently.
 *
 * `level` (default 3) decides the exported h1/h2/h3. `size` (default: the
 * level, so existing callers keep their look) is the visual size: 1 = display,
 * 2 = title, 3 (and anything unparsable) = the smallest heading, matching
 * the historical `headingVariantForLevel` scale. Omitting both keeps the
 * pre-#20 look — a compact level-3 heading.
 */
export function headingStyleFor(
  level: HeadingLevel | undefined,
  size: HeadingLevel | undefined,
): HeadingStyle {
  const resolvedLevel = level ?? 3;
  // No size: the level keeps its historical look (codex review on #20 —
  // a size default of 3 shrank every existing page h1 to `heading`).
  const resolvedSize = size ?? resolvedLevel;
  return {
    variant:
      resolvedSize === 1 ? "display" : resolvedSize === 2 ? "title" : "heading",
    level: resolvedLevel,
  };
}
