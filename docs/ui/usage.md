# Using the design system

Widgets in Phase 06+ build screens from `@guia-la/ui`. The package owns every
color value, the type and spacing scales, and the state components. A widget
reads tokens and passes translated strings. It does not define its own styling
constants or copy a palette from another destination.

The snippets below import from the package entry point `@guia-la/ui`, declared
in `packages/ui/package.json`. Consumers import the package root rather than
internal `src` paths: the workspace boundary lint rejects deep
`@guia-la/ui/src/...` imports.

## Tokens and theme

Wrap the tree once. `ThemeProvider` takes an initial preset id and a mode
setting (`system`, `light` or `dark`). `system` follows the OS scheme.

```tsx
import { ThemeProvider } from "@guia-la/ui";

export function Root({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider initialPresetId="cotijuba" initialModeSetting="system">
      {children}
    </ThemeProvider>
  );
}
```

Read tokens at render time with `useTheme()`. The token object holds
`colors`, `typography`, `spacing`, `radius` and `elevation`.

```tsx
import { View } from "react-native";
import { useTheme } from "@guia-la/ui";

function PlaceCard() {
  const { tokens } = useTheme();
  return (
    <View
      style={{
        backgroundColor: tokens.colors.surface,
        borderRadius: tokens.radius.lg,
        padding: tokens.spacing.lg,
      }}
    />
  );
}
```

`useTheme()` also returns `preset`, `presetId`, `mode`, `modeSetting`,
`setPreset` and `setMode`. Call `setPreset("serra")` or `setMode("dark")` to
switch live; no reload is needed. Outside a provider the hook returns the
default preset (`cotijuba`, light mode) and both setters are no-ops. It never
throws.

Two presets ship: `cotijuba` (pilot, deep teal and lime on warm off-white) and
`serra` (synthetic slate-indigo and amber demo palette). Both are exported as
`cotijubaPreset` and `serraPreset`, and both appear in the `themePresets`
registry. Each has a light and a dark color set. Dark mode is a deliberate
surface family, not inverted light. Both palettes await owner visual sign-off.

Strings always come from the i18n layer. A primitive receives translated text
as props and never imports an i18n package.

```tsx
import { useTranslation } from "react-i18next";
import { EmptyState } from "@guia-la/ui";

function NoPlaces() {
  const { t } = useTranslation();
  return (
    <EmptyState
      title={t("places.empty")}
      description={t("places.emptyDetail")}
      headingLevel={1}
    />
  );
}
```

## Primitives

These are the components exported from `packages/ui/src/index.ts`:

- `Button` — a pressable action; primary, secondary or ghost, with disabled and loading states.
- `Card` — a surface container with token radius, border, padding and elevation.
- `Chip` — a compact status label; give it `onPress` when it is an action.
- `Heading` — text with a semantic heading level (`level`) and a separate visual size (`size`).
- `ListRow` — one row of a list or directory, with title, description and optional trailing or below slots.
- `Text` — body copy and labels; `variant` picks a typography role.
- `EmptyState` — a list or directory with no content, with one clear next action.
- `ErrorState` — a failed async action, with a retry that visibly fires.
- `MapPlaceholder` — a named stand-in where a real map will later appear.
- `OfflineBanner` — a polite status line when content comes from cache or is unavailable.
- `Skeleton` — a loading placeholder that stops pulsing under reduced motion.
- `TextInput` — a field with label, hint and error scaffolding.

The same barrel exports pure helpers for style and accessibility work inside
the package: `buttonVariantColors`, `BUTTON_VARIANTS`,
`BUTTON_DISABLED_OPACITY`, `chipToneColors`, `CHIP_TONES`, `elevationStyle`,
`SHADOW_OPACITY`, `headingStyleFor`, `textStyleFor`, `HEADING_LEVELS`,
`hitSlop`, `MIN_HIT_TARGET`, `fieldBorderColor`, `fieldHelperColor`,
`fieldHelperId`, `fieldInputColors`, `listRowAccessibilityLabel`,
`listRowPressableLabel` and `mapPlaceholderAccessibilityLabel`. Token schema
helpers (`parseThemePreset`, the `colorHexSchema` and `themePresetSchema`
validators) and WCAG helpers (`contrastRatio`, `relativeLuminance`,
`parseHexColor`, `WCAG_AA_TEXT`) are exported too. Widgets consume tokens;
they rarely need these helpers directly.

## Forbidden

| Forbidden | Gate that catches it |
| --- | --- |
| Hardcoded colors — hex, `rgb()`, CSS names, interpolated color heads — outside the token layer | `pnpm brand-colors:check`, also run by `pnpm check`. It scans `packages/ui/src` and `apps/app/src` and skips `src/tokens/`, `src/theme/` and test files. |
| User-facing string outside the i18n catalogs (D-14) | `pnpm i18n:check` catches catalog drift: six locales, the same keys, non-empty values and matching placeholders. A literal in a component has **no automated gate yet**; review catches it. |
| Destination id (`cotijuba` / `serra`) in shipped `packages/ui` code | **No automated gate yet.** The phase-03 acceptance gate uses a manual grep over `packages/ui/src/components`. Stories and tests may name preset ids; they are review surfaces, not shipped UI. |
| Color as the only signal for status, error or selection | **No automated gate yet.** `pnpm a11y` checks contrast and accessible names, not color-only meaning. Pair color with text, shape or an icon. |
| Touch target below 44 pt (`MIN_HIT_TARGET`) | **No general automated gate yet.** Individual components have unit tests (for example `buttonHitTarget.test.ts` and `hitSlop.test.ts`) that run under `pnpm test`. |
| Skipped Heading levels or more than one h1 on a page | **No automated gate yet.** The app's empty/error branches use `stateHeadingLevel()` with its own unit test, and `Heading` sets `aria-level`. Nothing scans a whole screen for heading order. |

Also forbidden by `planning/src/phases/phase-03.md`: porting shadcn/Radix DOM
primitives, adopting Storybook 11 or any beta peer, imports into `packages/ui` from
`apps/*`, `packages/widgets/*` or any widget (`packages/ui` depends only on
`react`, `react-native` and its own token module), and `Platform.OS` style forks without a comment explaining
why tokens cannot express the difference. **No automated gate yet** for these;
review enforces them.

## Adding a primitive

Work through this checklist in the same PR:

1. **Tokens only.** Put color values in `packages/ui/src/theme/presets.ts` and
   the vocabulary in `packages/ui/src/tokens/types.ts`. Put style resolution
   in a pure `*.ts` file next to the component with a unit test. Components
   read `useTheme().tokens`. Add or change token data with tests, not literals.
2. **i18n strings.** The primitive takes strings as props and imports no i18n
   package. Translate at the call site. Any new app string must be added to
   all six catalogs under `apps/app/src/i18n/locales/` (`en`, `pt-BR`, `es`,
   `fr`, `nl`, `de`) or `pnpm i18n:check` fails.
3. **Stories in the state matrix.** Add a colocated `*.stories.tsx` using
   `ThemeStoryFrame` and `THEME_STORY_CASES` from
   `packages/ui/src/components/story-frame.tsx` so the primitive is reviewed
   in `cotijuba` and `serra`, each in light and dark. Use `LocaleMatrix` and
   the copy in `packages/ui/src/stories/fixtures.ts` so the story renders in
   en, pt-BR and de (de is the long-text overflow case). Cover loading,
   empty, error and offline as well as light and dark; justify any `n/a` cell
   in the story file.
4. **`pnpm a11y`.** The axe scan must report zero serious or critical
   findings. A story that throws or renders nothing fails the gate.
5. **`pnpm visual:update`.** This is the only writer of the PNG baselines under
   `tools/visual-check/__screenshots__/`. It runs inside the pinned container;
   see `tools/visual-check/README.md`. Review the changed PNGs in the PR and
   get owner approval before merge. Delete orphan PNGs by hand.
6. **Tests.** Add unit tests for the pure style mapping and any contrast
   pairs. Run `pnpm test` and `pnpm storybook:build`.
7. **Docs.** Export the component and its props type from
   `packages/ui/src/index.ts` and add its one-line description above.

## Gates

- `pnpm check` — format, lint, typecheck, `i18n:check`, `brand-colors:check`
  and unit tests. The fast local gate.
- `pnpm a11y` — axe over the built Storybook. Needs a browser and a Storybook
  build, so it stays outside `pnpm check`.
- `pnpm visual` / `pnpm visual:update` — screenshot compare and baseline
  update in the pinned Docker image. Compare never writes; update is the only
  writer and needs owner review of the PNGs. Policy in
  `tools/visual-check/README.md`.
- `pnpm storybook:build` — the static web story build. This is the review
  surface Phase 04 publishes.
