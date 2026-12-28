import {
  DEFAULT_DESTINATION_ID,
  DESTINATION_IDS,
  type DestinationKey,
} from "@guia-la/core/identity";

import type {
  ElevationScale,
  RadiusScale,
  SpacingScale,
  ThemePreset,
  TypographyScale,
} from "../tokens/types";

/**
 * Theme presets (phase 03, task 4). Synthetic palettes derived from the
 * planning packet's visual language (deep teal, lime accent, warm
 * off-white) — no claim of real destination branding; the owner signs off
 * or tunes them as data.
 *
 * Functional hues (danger/success/warning/focus) are shared across
 * presets: they signal meaning, not destination identity.
 */

/** Scales are mode-independent and shared between presets (read-only). */
const typography: TypographyScale = {
  display: {
    fontSize: 34,
    lineHeight: 40,
    fontWeight: "700",
    letterSpacing: -0.6,
  },
  title: {
    fontSize: 23,
    lineHeight: 30,
    fontWeight: "700",
    letterSpacing: -0.3,
  },
  heading: {
    fontSize: 19,
    lineHeight: 25,
    fontWeight: "700",
    letterSpacing: 0,
  },
  body: { fontSize: 16, lineHeight: 24, fontWeight: "400", letterSpacing: 0 },
  bodySmall: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: "400",
    letterSpacing: 0,
  },
  caption: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "400",
    letterSpacing: 0,
  },
  label: { fontSize: 14, lineHeight: 18, fontWeight: "700", letterSpacing: 0 },
};

const spacing: SpacingScale = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  "2xl": 32,
};

const radius: RadiusScale = {
  none: 0,
  sm: 8,
  md: 14,
  lg: 22,
  xl: 28,
  full: 9999,
};

const elevation: ElevationScale = {
  none: 0,
  low: 2,
  mid: 6,
  high: 12,
};

const functionalHues = {
  danger: "#B3261E",
  success: "#1E6B34",
  warning: "#8A5A00",
} as const;

/**
 * Shadow color, shared by both modes of every preset (mode-independent by
 * design, PR #19 review): depth is cast by a dark color in light and dark
 * mode alike — following the text role gave dark cards a light halo.
 */
const shadowColor = "#000000";

const functionalHuesDark = {
  danger: "#F2B8B5",
  success: "#8FD6A0",
  warning: "#E8C268",
} as const;

/**
 * Border role floor (PR #19 review round 2): the idle field boundary must
 * reach WCAG 1.4.11 non-text contrast (≥ 3:1) against both adjacent colors —
 * the surface fill inside and the page background outside — in every preset
 * and mode. Both presets therefore carry deliberately darker light-mode
 * borders and lighter dark-mode borders than a hairline would be; the
 * contrast tests in fieldStyles.test.ts are the guardrail, and owner tuning
 * must keep them green (same rule as the AA text floor).
 */
const borders = {
  cotijubaLight: "#6F8A85", // 3.72:1 surface / 3.46:1 background
  cotijubaDark: "#6B959B", // 4.25:1 surface / 5.29:1 background
  serraLight: "#85827B", // 3.84:1 surface / 3.43:1 background
  serraDark: "#687385", // 3.29:1 surface / 3.71:1 background
} as const;

/** Manrope (OFL) is a file of the site: apps/app/public/fonts. */
const manrope = 'Manrope, system-ui, -apple-system, "Segoe UI", sans-serif';

/**
 * `cotijuba` — pilot destination, as drawn for cotiju.app (issue #216, the
 * owner's pick of 2026-12-27): river ink, sand yellow and a warm accent on a
 * warm off-white. Dark mode is a deep-river family, not inverted light.
 *
 * The two backgrounds are the ones from before: the phone apps' splash screen
 * repeats them (app.config.ts), and changing that file spends store builds.
 */
const kindColors = {
  beach: { background: "#0B6B78", foreground: "#FFFFFF" },
  restaurant: { background: "#A84414", foreground: "#FFFFFF" },
  stay: { background: "#3B4D8C", foreground: "#FFFFFF" },
  waterfall: { background: "#155E9E", foreground: "#FFFFFF" },
  trail: { background: "#216B3E", foreground: "#FFFFFF" },
  culture: { background: "#7B2D6E", foreground: "#FFFFFF" },
  attraction: { background: "#8C5200", foreground: "#FFFFFF" },
  service: { background: "#455A64", foreground: "#FFFFFF" },
} as const;

export const cotijubaPreset: ThemePreset = {
  id: "cotijuba",
  defaultMode: "light",
  kinds: kindColors,
  colors: {
    light: {
      background: "#F7F3E8",
      surface: "#FFFFFF",
      text: "#0B2D36",
      textMuted: "#41626A",
      primary: "#0B4A55",
      onPrimary: "#FFFFFF",
      accent: "#A8480F",
      border: borders.cotijubaLight,
      focus: "#0E7490",
      shadow: shadowColor,
      soft: "#DCECE6",
      highlight: "#FFD98A",
      onHighlight: "#0B2D36",
      next: "#FF8A4C",
      bar: "#0B2D36",
      onBar: "#FFFFFF",
      ...functionalHues,
    },
    dark: {
      background: "#0C1F1B",
      surface: "#0F303A",
      text: "#EEF7F3",
      textMuted: "#A9C4C2",
      primary: "#7FD6CB",
      onPrimary: "#061D24",
      accent: "#FFB37F",
      border: borders.cotijubaDark,
      focus: "#5FD4D4",
      shadow: shadowColor,
      soft: "#143A45",
      highlight: "#FFD98A",
      onHighlight: "#0B2D36",
      next: "#FF8A4C",
      bar: "#0B2D36",
      onBar: "#FFFFFF",
      ...functionalHuesDark,
    },
  },
  typography,
  spacing,
  radius,
  elevation,
  webFontFamily: manrope,
};

/**
 * `serra` — synthetic mountain demo. Slate-indigo + amber on cool
 * off-white; exists to prove a second destination is data, not a fork.
 */
export const serraPreset: ThemePreset = {
  id: "serra",
  defaultMode: "light",
  kinds: kindColors,
  colors: {
    light: {
      background: "#F4F2ED",
      surface: "#FFFFFF",
      text: "#232B3A",
      textMuted: "#5A6472",
      primary: "#2F3E68",
      onPrimary: "#F4F2ED",
      accent: "#A05418",
      border: borders.serraLight,
      focus: "#2E5FA3",
      shadow: shadowColor,
      soft: "#E3E5EC",
      highlight: "#F2C979",
      onHighlight: "#232B3A",
      next: "#F0A06A",
      bar: "#232B3A",
      onBar: "#FFFFFF",
      ...functionalHues,
    },
    dark: {
      background: "#14181F",
      surface: "#1D232D",
      text: "#ECEEF2",
      textMuted: "#A6ADBB",
      primary: "#9DB2F0",
      onPrimary: "#14181F",
      accent: "#E8B44F",
      border: borders.serraDark,
      focus: "#8FB7F5",
      shadow: shadowColor,
      soft: "#272F3D",
      highlight: "#E8B44F",
      onHighlight: "#14181F",
      next: "#F0A06A",
      bar: "#232B3A",
      onBar: "#FFFFFF",
      ...functionalHuesDark,
    },
  },
  typography,
  spacing,
  radius,
  elevation,
};

const PRESETS_BY_DESTINATION = {
  cotijuba: cotijubaPreset,
  serra: serraPreset,
} satisfies Record<DestinationKey, ThemePreset>;

/** Registry a provider (or a Phase 06 destination manifest) resolves against. */
export const themePresets = Object.fromEntries(
  DESTINATION_IDS.map((id) => [id, PRESETS_BY_DESTINATION[id]]),
) as Record<DestinationKey, ThemePreset>;

export const DEFAULT_PRESET_ID = DEFAULT_DESTINATION_ID;

export const defaultPreset: ThemePreset = themePresets[DEFAULT_PRESET_ID];
