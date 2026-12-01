# Plan: token layer + theme engine (phase 03 tasks 3–4)

Spec: [spec.md](spec.md). Runs in worktree `phase-03-tokens`; two PR units
(03-3 tokens, 03-4 theme engine) landing from this branch in order.
Tasks 5–6 (primitives) run in worktree `phase-03-primitives` as PR #19 —
see the section at the end.

## Files

New (`packages/ui`):

| File | Content |
| --- | --- |
| `src/tokens/types.ts` | role/step const arrays + TypeScript token contract (`ColorRole`, `TypographyToken`, `ThemeTokens`, `ThemeMode`, `ModeSetting`, …) |
| `src/tokens/contrast.ts` | `contrastRatio()`, `relativeLuminance()`, hex parser, `WCAG_AA_TEXT` |
| `src/tokens/schema.ts` | zod schemas for hex, color sets, scales, presets; `parseThemePreset()` |
| `src/theme/presets.ts` | `cotijuba`, `serra`, registry, `defaultPreset` |
| `src/theme/resolve.ts` | `resolveMode`, `resolvePreset` (warn-once fallback), `selectTokens` |
| `src/theme/ThemeProvider.tsx` | context + `ThemeProvider` + `useTheme` |
| `src/tokens/Tokens.stories.tsx` | swatch/scale sheet story per preset × mode + interactive args |
| tests: `src/tokens/contrast.test.ts`, `src/tokens/schema.test.ts`, `src/theme/theme.test.ts` | see below |

Changed:

| File | Change |
| --- | --- |
| `packages/ui/src/index.ts` | export tokens, theme, Text (replaces `export {}`) |
| `packages/ui/src/components/Text.tsx` | default color from `useTheme()` tokens (explicit style still wins) |
| `packages/ui/src/components/Text.stories.tsx` | stories under both presets × both modes + provider-less default |
| `packages/ui/package.json` | add `zod` dependency |
| `apps/app/package.json` | add `@guia-la/ui` workspace dependency |
| `apps/app/src/app/_layout.tsx` | nest `@guia-la/ui` `ThemeProvider` (preset from `expo.extra.destinationId`, mode `system`) |
| `pnpm-lock.yaml` | via `pnpm install` |

## Order (TDD)

1. Red: `contrast.test.ts` (known WCAG values) → implement `contrast.ts` → green.
2. Red: `schema.test.ts` (missing role / bad hex / unknown key rejected; presets accepted) → implement `types.ts` + `schema.ts` → green.
3. Red: `theme.test.ts` (role coverage both modes; AA ratios per preset × mode; resolve functions; warn-once fallback) → implement `presets.ts` + `resolve.ts` → green.
4. `ThemeProvider.tsx` + `index.ts` exports (typecheck-proven; provider logic is the already-tested pure functions plus `useState`/`useMemo` wiring).
5. Stories (Tokens sheet; Text under presets/modes), `Text.tsx` token default.
6. App wiring (`_layout.tsx`, package deps) + `pnpm install`.
7. Full gates: `pnpm check`, `./scripts/check.sh`, `pnpm s1`, `pnpm storybook:build`.

Red and green runs are appended to the orchestrator scratchpad log
(`p03-34-tdd.txt`), quoted in the PR evidence per docs/evidence/PR-EVIDENCE.md.

## Risks

- **Zod record semantics** (v4 exhaustiveness of `z.record(z.enum(…), …)`):
  pinned by the explicit "rejects a missing role" test; if the installed
  zod disagrees, fall back to a strict object schema built from the role
  arrays.
- **Metro resolving `react-native` from `packages/ui`** (first RN import
  inside a workspace package consumed by the app): same layout already
  proven by Vite (S9) and by `@guia-la/core` under metro; `pnpm s1` is the
  gate that proves it. If it fails, the fix is metro/watchfolder config,
  not a token change.
- **Contrast floor vs palette taste**: initial values were picked to pass
  with headroom (≥ 5.3:1 for the muted pairs; ≥ 6.6:1 for `onPrimary`);
  owner tuning must keep the tests green — they are the guardrail, not the
  taste.
- **App bundle size**: `ThemeProvider` adds zod to the app graph via
  `@guia-la/ui`. The app already depends on zod directly (config validation),
  so no new top-level dependency enters the bundle — but the shared import
  must not drift versions (both `^4.6.7`).

## Deferred (recorded decisions)

- **`ThemedText`/`Screen` migration to `useTheme`**: deliberately **not** in
  these PRs. `Screen` takes its background from expo-router's theme while
  `ThemedText` takes its color from the same source; migrating only
  `ThemedText` would split the palette source across two systems inside one
  screen. Batch-1 PR (03-5) migrates `Screen`, `ThemedText` and the
  journey UI to `@guia-la/ui` tokens in one cut-over, when the real
  primitives exist.
- Elevation-on-iOS shadow triples (see spec open questions — resolved by
  task 5's `elevation.ts`; the spec entry is struck through).

## Tasks 5–6: primitives batches 1+2 (PR #19)

Spec updates for the vocabulary and floors live in [spec.md](spec.md);
this section records what the primitives PR changed, in what order, and
why it landed as one unit. Worktree `phase-03-primitives`.

### Files

New (`packages/ui/src/components/`), batch 1 (task 5): `Button.tsx` +
`buttonStyles(.test).ts`, `Card.tsx`, `Chip.tsx` + `chipStyles(.test).ts`,
`Heading.tsx` + `textStyles(.test).ts`, `ListRow.tsx`, `Text.tsx`
(token default), `elevation(.test).ts`, `hitSlop(.test).ts`,
`story-frame.tsx`, and one `.stories.tsx` per primitive.

New, batch 2 (task 6): `EmptyState.tsx`, `ErrorState.tsx`,
`MapPlaceholder.tsx`, `OfflineBanner.tsx`, `Skeleton.tsx` +
`useReduceMotionPreference.ts` + `reduceMotionStore(.test).ts` (added in
review round 1), `TextInput.tsx` + `fieldStyles(.test).ts`, plus stories.

Changed: `packages/ui/src/index.ts` (primitive exports),
`packages/ui/src/tokens/types.ts` (`shadow` role — thirteenth),
`packages/ui/src/theme/presets.ts` (shadow value; border values raised to
the 1.4.11 floor in review round 2), `apps/app` journey UI cut over to
`@guia-la/ui` tokens (`_layout.tsx`, `index.tsx`, places list/detail,
`journey-ui.tsx`, `not-found-view.tsx`, `screen.tsx`; `themed-text.tsx`
deleted; `navigation-theme(.test).ts` added), `tools/brand-colors-check/`
(gate + its own test file), `package.json` / `scripts/` wiring.

### Order

1. Pure style resolution first with tests: `buttonStyles`, `chipStyles`,
   `textStyles`, `elevation`, `hitSlop` (red → green each).
2. Batch 1 components + stories over those pure functions.
3. `fieldStyles` tests → batch 2 components + stories.
4. App cut-over in one move (no half-migrated palette source).
5. Brand-color gate last — it guards the finished surface.
6. Review rounds: round 1 added the shared reduce-motion store,
   navigation theme, `shadow` role; round 2 (this change) widened the
   gate to `packages/ui/src` + JSX attribute colors, raised the idle
   border to ≥ 3:1 (WCAG 1.4.11), and fixed Chip hitSlop, TextInput
   helper wiring and the reduce-motion ordering — red/green runs in the
   orchestrator's `p19c-tdd.txt`.

### Tests that prove it

Every style mapping is a pure function with per-preset × per-mode unit
tests (button/chip/text/elevation/hitSlop/field styles); contrast is
asserted with the tested `contrastRatio()` (AA text floor; idle border ≥
3:1 against surface and background). The gate has its own contract test
file, including a failable exclusion test and JSX attribute forms.

### Why one PR for tasks 5+6

Batch 2 builds directly on batch 1's scaffolding (`elevation`,
`hitSlop`, `fieldStyles` reuse the same pure-function pattern), the app
cut-over only makes sense once both batches exist — replacing
`Screen`/`ThemedText`/journey UI with a half-set of primitives would
split the palette source across two systems inside one screen (the exact
deferral recorded above) — and the brand-color gate is only enforceable
when the full primitive surface it scans exists.

## Task 9: visual diff baseline (PR 03-9)

Goal: screenshot every story on Chromium, store the baselines in the repo,
and document a threshold policy. Local-only in this PR. Wiring it into CI is
a later governance PR that needs owner approval.

Both seniors reviewed a draft (2026-12-01): Opus 5.5 "CHANGE" (78) and
codex gpt-6.2-sol "CHANGE" (96). Their changes are folded in below.

### Decisions

- **Runner:** `@playwright/test` 1.65.1 (matches the `playwright` pin)
  with `toHaveScreenshot`. Config: `playwright.visual.config.ts` at the
  repo root, one Chromium project.
- **Determinism:** the run happens only inside
  `mcr.microsoft.com/playwright:v1.65.1-noble@sha256:766137e2d9caad4744187e53cdc89320ba6f2eb57cff097374020944b44dd0a9`
  (linux/amd64, pinned by digest). `scripts/visual.sh` builds Storybook
  and runs the tests inside the container. It runs as the host user, so
  written files are not root-owned. It keeps `node_modules` in a named
  volume, so the container's native binaries never mix with the host's.
  A bundled webfont alone was rejected: anti-aliasing, Skia and fallback
  fonts still differ between hosts.
- **Scope:** all stories, captured once each, named by story id. The
  preset-specific stories already pin preset and mode through
  `ThemeStoryFrame`, so toolbar globals would only produce duplicates.
- **Capture:** an element screenshot of the theme decorator's wrapper, not
  the viewport. Tall matrices must not be clipped. Viewport 390 wide, DPR 1.
- **Stability:** wait for `storyRenderFailure` (story-render.mjs) to be
  clean, then for `document.fonts.ready` and image decoding. Pin
  `reducedMotion: 'reduce'` (Skeleton already stops pulsing),
  `animations: 'disabled'`, `caret: 'hide'`, locale `en-US`, timezone
  `UTC` and `colorScheme: 'light'`. Move the mouse to 0,0 and hide
  scrollbars. Use one worker unless three repeat runs show zero diffs.
- **Threshold policy:** per-pixel `threshold: 0.2` and
  `maxDiffPixels: 0`. A ratio would let a 1px padding change on a small
  primitive pass. Loosen only with evidence of noise from repeat runs, and
  record why here.
- **Compare never writes:** `pnpm visual` runs with
  `--update-snapshots=none`, so a missing baseline fails.
  `pnpm visual:update` is the only writer, and a PR that changes baselines
  needs owner review of the images.
- **Storage:** plain git, no LFS. `snapshotPathTemplate` is set
  explicitly. Actual and diff images stay out of git. The PR reports the
  measured total size.
- **Shared server:** the static server moves out of `a11y-check.mjs` into a
  shared module that both gates use. `pnpm a11y` behavior is unchanged.

### Files

- `tools/story-server/` (new): the static server extracted from
  `a11y-check.mjs`, with its tests. `a11y-check.mjs` imports it.
- `playwright.visual.config.ts`, `tools/visual-check/visual.spec.ts` (new).
- `tools/visual-check/README.md` (new): the policy and the update procedure.
- `tools/visual-check/__screenshots__/` (new): the baselines.
- `scripts/visual.sh` (new), root `package.json` scripts
  `visual` and `visual:update`, and `.gitignore` for test output.

### Tests that prove it

- Unit tests for the extracted server, and `pnpm a11y` still reporting
  0/0 over 90 stories.
- Three repeat `pnpm visual` runs in fresh containers with zero diffs.
- Red/green: a deliberate 1px padding change in one primitive fails, and
  the revert passes. A story that renders nothing also fails. Both runs are
  quoted in the PR.

### Implementation notes (where it differs from the decisions above)

- **Rootless Docker:** `--user <host uid:gid>` maps to an unmapped subuid
  on a rootless daemon and cannot write the bind mount (the Storybook build
  failed with `EACCES`). `scripts/visual.sh` detects rootless and runs as
  container `0:0`, which maps back to the host user. On a rootful daemon it
  passes the host uid:gid. Either way, written files are owned by the host
  user.
- **pnpm in the image:** the image ships Node 26 without corepack, so the
  script runs the pinned `packageManager` pnpm through `npx`. Storybook is
  built inside the container (Node 26). The repo's own gates still use the
  `.nvmrc` Node.
- **Vitest:** the `tools` project excludes `tools/visual-check/**`, because
  the spec runs under Playwright's runner, not vitest.
- **Readiness:** navigation waits for `load`, not `networkidle`. The
  explicit story-content wait (15 s bound) is the readiness signal.
- **Orphan baselines (PR #26 review):** `visual.spec.ts` also runs
  `baseline set matches the story set` in both modes, naming every PNG in
  `__screenshots__/` with no story in the built index. Discovering fewer
  stories can no longer leave committed baselines unchecked.
  `--update-snapshots` never deletes files, so a removed or renamed story's
  PNG must be deleted by hand in the same PR.
- **Worktree-safe volumes (PR #26 review):** Docker named volumes are
  daemon-wide, so `scripts/visual.sh` adds the first 8 hex chars of
  `sha256` of the absolute repo path to every `guia-la-visual-*` volume name.
  Concurrent worktrees no longer share and relink the same `node_modules`.

### Evidence (2026-12-01)

- 90 baselines, 2.7M.
- The junior ran `pnpm visual` 3 times with zero diffs:
  `90 passed (2.4m)`, `(2.2m)`, `(2.5m)`.
- After the `load` change, the orchestrator ran it again: `90 passed (1.4m)`.
- Red, 1px padding change in `Card.tsx`: `7 failed`. One failure message:
  "Expected an image 358px by 82px, received 358px by 84px".
- Red, a story rendering null: "story rendered nothing
  (#storybook-root has no content)", `1 failed`.
- Green after the revert: `90 passed`.

## Task 10: usage docs (PR 03-10)

Added `docs/ui/usage.md`: how a widget consumes tokens and the theme provider,
the primitives exported from `packages/ui/src/index.ts`, the forbidden list
with the gate (or "no automated gate yet") for each item, the add-a-primitive
checklist, and the four gates (`pnpm check`, `pnpm a11y`, `pnpm visual` /
`visual:update`, `pnpm storybook:build`). Every import path and export named
in the doc was checked against the source with grep; the commands and their
output are in the PR evidence. No code or gate changed.

Checked with `pnpm exec prettier --check docs/ui/usage.md
docs/features/phase-03-design-system/plan.md` (exit 0) and `./scripts/check.sh`
(exit 0, ends `check: OK`).

## Pending owner sign-off

- [ ] Visual sign-off of the `cotijuba` preset (light and dark).
- [ ] Visual sign-off of the `serra` preset (light and dark) — synthetic
  palette, expected to be tuned.
- [ ] The thirteen-role semantic color vocabulary itself — `background`,
  `surface`, `text`, `textMuted`, `primary`, `onPrimary`, `accent`,
  `border`, `danger`, `success`, `warning`, `focus`, `shadow` (the
  `shadow` role was added with the primitives, task 5, and is
  mode-independent in the shipped presets; renaming a role later is a
  breaking change across all consumers).

The agent reports measured contrast ratios per preset and mode; aesthetics
remain with the owner per phase-03.md.

### codex review on #19 (2026-11-25)

`codex review --base main` (gpt-6.2-sol, low) reported no critical/high
findings, so the OhMyBug hunt is not triggered. Both findings fixed test-first:

- **P2 badges crowd the place name**: the places list passed its
  translation badges as ListRow's non-wrapping `trailing` sibling, which
  could take the row's width from the title on narrow screens. ListRow has
  a `below` slot inside the title column; the list passes the badges there
  in a wrapping row (`listRowBelow.test.ts`, rendered on react-native-web).
- **P3 Button narrower than 44 pt**: only `minHeight` was enforced;
  `buttonHitTarget()` sets both axes (`buttonHitTarget.test.ts`).

## Tasks 7–8: state-matrix stories + accessibility pass (PR 03-7 / 03-8)

Spec: [spec.md](spec.md). Runs in worktree `phase-03-states`, stacked on
PR #19. Two task units, one branch. The S9 runtime ("Both" mode) is
unchanged; these add the review matrix and the axe gate on top of it.

### Deferred findings fixed first (TDD, from PR #19 review)

- **03-78a TextInput helper live region**: the helper `Text` now stays
  mounted even when empty (`fieldHelperLiveRegion()` → always
  `accessibilityLiveRegion="polite"`), so a new validation error lands in a
  region that already existed and is announced on Android (W3C ARIA22);
  previously the region mounted with its message and was read unreliably.
  `aria-describedby` still only points at a non-empty helper.
- **03-78b heading level**: `EmptyState` and `ErrorState` take a
  `headingLevel` prop (default 2); the app's list/detail empty+error
  branches pass level 1 so each page keeps exactly one h1. The *semantic*
  level and the *visual* size are separate props (PR #20 review): a state
  title is level 1 without changing typography, so the compact look the
  primitives shipped with is preserved. The empty/error branches' level-1
  choice is proven by a unit test of the app's state-to-level function
  (`apps/app/src/lib/state-heading-level.test.ts`), **not** by `pnpm s1` —
  the static export is seeded synchronously from the fixture loader, so it
  only ever renders the loaded branch and cannot reach the empty/error
  branches at all (the earlier "proven by pnpm s1" claim was wrong).
- **03-78c brand-colors-check extensions**: `SOURCE_EXTENSIONS` now also
  scans `.mjs/.cjs/.mts/.cts` (and `TEST_FILE` covers them), so a color
  literal in an ESM/CommonJS module no longer slips past the gate. New
  `collectFindings` test plants a hex in each extension under a scan root.
  The `TEST_FILE` pattern itself was `[c|m]?` — `|` is a literal inside a
  character class — and accepted bogus `.test.mtsx`/`.test.cjsx`; it is now
  `\.(?:[cm][jt]s|[jt]sx?)$` and `isTestFile` is exported so the gate's own
  predicate (not a copy) is what the new test exercises (PR #20 review).

### PR #20 review round 1 fixes (17 threads)

- **State matrix double OfflineBanner** (`StateMatrix.stories.tsx`): the
  `Surface` wrapper rendered an `OfflineBanner` and `OfflineStateView`
  rendered another, so the offline cells showed two status regions
  announcing the same message — a layout the app never produces. The
  wrapper's banner is removed; the offline state owns the only one.
- **Heading semantics/visual split** (`Heading.tsx`, `headingStyle.ts`,
  `EmptyState.tsx`, `ErrorState.tsx`): `level` sets the semantics (the
  exported h1/h2/h3) and, when `size` is omitted, also the visual size; a new
  `size` prop (1-3) overrides the visual size. The state primitives' titles keep their compact look while being
  able to be the page's h1 — the earlier "default 2" and the app's
  `headingLevel={1}` silently enlarged them to `title`/`display` type, a
  visual change without owner sign-off. `headingStyleFor` is pure and
  unit-tested (`headingStyle.test.ts`).
- **App state → heading level** (`apps/app/src/lib/state-heading-level.ts`):
  the empty/error branches' level-1 choice is a pure function with a unit
  test, replacing the incorrect "proven by pnpm s1" claim (s1 never
  renders those branches).
- **TextInput live region** (`textInputLiveRegion.test.ts`): the old test
  asserted a constant; the new one renders `TextInput` with no hint/error
  and asserts the polite region exists before any message, then that an
  error lands inside it. react-native resolves to its Flow source under
  vitest, so it renders against react-native-web (the DOM the gate sees).
- **ListRow accessible-name branching** (`listRowLabel.ts`): the changed
  logic is extracted as the pure `listRowPressableLabel` with tests for all
  platforms: only a non-empty caller label overrides the composed name. A
  labelled trailing wrapper works for pressable and non-pressable rows on all
  platforms, preserving visible below content in the composed name. React
  Native 0.88.1's iOS `RCTRecursiveAccessibilityLabel`
  (`React/Fabric/Mounting/ComponentViews/View/RCTViewComponentView.mm:1502`)
  and Android `getTalkbackDescription`
  (`ReactAndroid/src/main/java/com/facebook/react/uimanager/ReactAccessibilityDelegate.kt:945`)
  support composing labelled children. Device verification with VoiceOver and
  TalkBack remains a release checklist item.
- **a11y gate render detection** (`story-render.mjs`,
  `static-server-path.mjs`): the gate now fails a story that crashes (page
  error, Storybook's `sb-show-errordisplay` on **body**) or renders nothing
  (`#storybook-root` with zero children), instead of counting it as a clean
  scan. The static server's containment uses `path.relative`, so a sibling
  `<root>-other/x` cannot escape. Both helpers are pure and unit-tested;
  red/green demonstrated with two planted stories (a throw and a null
  render), then reverted.
- **Docs**: README gains the `pnpm a11y` note (manual, needs a browser);
  plan.md's CI section states plainly that the gate is manual and the CI
  wiring needs owner approval (governance); the state-matrix story header
  now justifies each state instead of claiming n/a coverage it did not
  have.

### Task 7 — state-matrix stories

- `packages/ui/src/stories/fixtures.ts`: per-locale story copy (en, pt-BR,
  de) for every primitive; de is the long-text overflow locale.
- `story-frame.tsx` gains `LocaleMatrix` + re-exports the fixtures, so a
  reviewer sees en/pt-BR/de side by side in every text-bearing primitive's
  `Locales` story.
- `StateMatrix.stories.tsx`: the loading / empty / error / offline /
  loaded matrix, each state rendered per locale, plus a `GermanLongText`
  story under all four preset×mode frames for overflow, and a
  `MapPlaceholderState`.
- `apps/storybook/.storybook/preview.tsx`: a global preset/mode switcher
  decorator driven by a Storybook toolbar (cotijuba/serra × light/dark),
  so a reviewer re-skins every story live without editing it. Per-preset
  matrix stories keep their own `ThemeStoryFrame` (inner provider wins).

### Task 8 — accessibility pass

- `@storybook/addon-a11y` added to `apps/storybook`; axe runs in the panel
  and `pnpm a11y` asserts over the built Storybook.
- `tools/a11y-check/a11y-check.mjs` + root `pnpm a11y`: serves
  `apps/storybook/dist`, drives the installed Chromium (Playwright, no
  download — uses `~/.cache/ms-playwright`), runs axe (wcag2a/2aa/21a/21aa)
  over every story, fails on any serious/critical. `--grep` isolates a
  story; `--storybook <dir>` points at a build.
- **A story that fails to render is a failure, not a clean scan (PR #20
  review)**: the gate no longer waits for the `iframe.html` shell element
  and counts any story as "scanned clean". It captures `pageerror`
  (an uncaught exception in the story), detects Storybook's
  `sb-show-errordisplay` on **body** (verified: Storybook 10 puts it on
  `<body>`, not `<html>`), and fails `#storybook-root` when it has zero
  children (a story that renders nothing, including `render: () => null`,
  leaves the root empty; every real story leaves the decorator wrapper plus
  the story's view). The predicates are pure and unit-tested in
  `story-render.test.ts`; red/green ran against two planted stories (a
  render throw → "Storybook error display is shown"; a `null` render →
  "story rendered nothing"), then the stories were removed. The static
  server's path check compares against the root boundary via
  `path.relative`, so a sibling `<root>-other/x` cannot be served
  (`static-server-path.test.ts`).
- **axe concurrency with the a11y addon**: `@storybook/addon-a11y` runs
  axe on each render in the same frame; once the fixed 350 ms sleep was
  replaced by the render wait, the gate's `analyze()` hit "Axe is already
  running" (exit 2 on the first `pnpm a11y` re-run). `analyze()` now goes
  through `withAxeBusyRetry` (`axe-busy-retry.mjs`), which retries only
  that error, bounded, and rethrows anything else (`axe-busy-retry.test.ts`).
- **codex review on #20** (2 × P2): (1) `size` defaulted to 3, which
  shrank every existing page h1 (home, not-found, places list, place
  detail) from `display` to `heading`; `size` now defaults to the level,
  so only callers that pass a size (the state primitives, `size={3}`)
  opt out of the level's look (`headingStyle.test.ts`, red then green).
  (2) `waitForFunction` got its options in the argument slot, so the
  15 s render timeout was ignored; the options now go third.
- Two real violations surfaced and fixed: the Button loading spinner
  (RNW `role="progressbar"` with no name — now `accessibilityHidden`,
  hidden because the button already announces busy) and the pressable
  ListRow's `label-content-name-mismatch` (a hand-built `", "`-joined label
  did not contain the rendered, space-less text — now RNW composes the name
  from children, WCAG 2.5.3). Deliberate red/green demonstrated with a
  planted empty pressable (`button-name`, critical) then reverted; runs in
  the orchestrator `p03-78-tdd.txt`.
- `FocusOrder.stories.tsx`: TextInput + Button focus-order stories (web
  react-native-web real DOM) for the phase QA journey 3.

### CI job (non-required)

The job now exists in `.github/workflows/ci.yml` as `a11y`, named
"Storybook a11y (not required)". It is not a required check; branch
protection requires only "Secret scan (trufflehog)" and "Docs checks".
It installs dependencies, caches Playwright browsers, installs Chromium,
builds Storybook, then runs `pnpm a11y`. Exit 1 is a serious/critical axe
violation or a story render failure. Exit 2 is no build, no stories or a
crash, never an axe violation.
`pnpm a11y` is still standalone and stays out of `pnpm check`: it needs a
browser and a built Storybook. The browser cache key carries the playwright
pin; bump the key when that pin changes.

Preconditions before the job can become required:

- Explain the one uncaptured exit-2 run.
- Consider disabling addon-a11y's automatic run in the CI canvas. It races
  the runner; an axe-busy retry exists.
- Replace networkidle with bounded readiness.
- Add a ListRow story with an explicit label.
- Add a deliberately failing a11y case.

### Gates kept green

`pnpm check`, `./scripts/check.sh` (ends `check: OK`), `pnpm s1`,
`pnpm storybook:build`, `pnpm a11y` — all exit 0; red/green runs quoted in
the orchestrator `p03-78-tdd.txt`. PR #20 review round 1 re-ran all five
after the fixes: `pnpm check` (37 files, 409 tests), `./scripts/check.sh`
(ends `check: OK`), `pnpm s1` (49 journey pages, exactly one h1 per page),
`pnpm storybook:build`, `pnpm a11y` (0 violations, 0 render failures across
90 stories) — runs quoted in the PR #20 evidence comment.
