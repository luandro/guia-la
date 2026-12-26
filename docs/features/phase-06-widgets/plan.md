# Plan: Phase 06 widget contract, compiler and two destination builds

Spec: [spec.md](spec.md). PR units follow the phase task table
(`planning/src/phases/phase-06.md:69-80`). Units 06-2 and 06-4 each
split into two sequential PRs: 06-2a/06-2b and 06-4a/06-4b. Unit
06-6b is in scope. The 12 open questions in intent.md are settled
under D-25 (2026-12-12). Unit 06-5b is dropped. Each unit commits its
failing test first and quotes the red and green runs (D-15). Each PR
targets about 400 changed lines. Generated output and lockfile
changes go in separate commits. Code units are hard PRs. Gates
land first, per guardrails first in `AGENTS.md`: 06-5 boundary
lint merges before the first widget packages (06-2a), and the
per-profile CI exclusion steps land in 06-4b with the first
generated app import, not in 06-8. Unit 06-8 keeps the Chromium,
rendered 404, and switcher CI steps. The workflow steps in 06-4b
and 06-8 follow `AGENTS.md` and D-24, including its stop list.
Dependency changes settled in intent.md follow D-25 item (b). File paths below name what exists
today. Files marked (new) do not exist yet.

## PR units

### 06-1 Widget contract SDK (depends on Phase 03)

- **Files:** `packages/widget-sdk/src/index.ts` (exists, currently
  `export {}`), `packages/widget-sdk/package.json` (exists, gains the
  same `zod` range as `packages/core/package.json`),
  `packages/widget-sdk/src/definition.ts` (new),
  `packages/widget-sdk/src/destination.ts` (new),
  `packages/widget-sdk/src/definition.test.ts` (new),
  `packages/widget-sdk/src/destination.test.ts` (new),
  `SPEC.md` section 6 (edit, to match the settled v1 contract).
- **Red test first:** schema tests fail on an empty stub: an unknown
  capability, a bad `id`, a missing `routes` field and a destination
  with an unknown widget id each pass nothing and name no field.
  A type test pins literal `id` inference through `defineWidget`.
  The v1 contract is settled (intent.md, spec requirement 1):
  required `id`, `version`, `capabilities`, `nativeDeps`,
  `configSchema` (zod), `routes`, `cards`, `stringKeys` and
  `stories`, with capabilities `location`, `maps` and `offlineMaps`
  only. `analyticsEvents` is optional and must stay empty until the
  owner decides analytics (approval-list item 13). Schema and type
  tests pin those fields, the capability mapping owned in
  `@guia-la/widget-sdk`, and `nativeDeps` validation against each
  widget's `package.json` dependencies.
- **Green proof:** `pnpm --filter @guia-la/widget-sdk typecheck` and
  `pnpm test`. The destination validator is a pure function over
  plain objects, so 06-3 tests it here without importing root files.
- **Risk:** `packages/widget-sdk/tsconfig.json` includes only `src`.
  Root-level destination and profile files (06-3) sit outside every
  package tsconfig, so `pnpm typecheck` (`pnpm -r typecheck` in root
  `package.json`) will not reach them. See spec Contradictions.
- **Governance:** the zod dependency commit (pin plus lockfile) is
  eligible under D-25(b), settled in this PR when its license,
  maintenance and `pnpm audit` checks pass, separate from code. The
  `SPEC.md` section 6 edit is a governance file change, so this PR
  needs D-24 review.

### 06-2a Three placeholder widget packages (depends on 06-1, 06-5)

The split into 06-2a and 06-2b is fixed. It is not triggered by diff
size. Each PR carries three widget packages, to meet the size target
in the intro.

- **Files (new, per widget in this PR):**
  `packages/widgets/places/`, `packages/widgets/transport/`,
  `packages/widgets/tides/`, each with `package.json`,
  `tsconfig.json`, `src/index.ts`, `src/screen.tsx`,
  `src/screen.test.tsx` and `src/<widget>.stories.tsx`. Each
  `package.json` depends on `@guia-la/widget-sdk` and `@guia-la/ui`
  (`workspace:*`), following `packages/fixtures/package.json`, and
  has `@guia-la/testing` as a devDependency (`workspace:*`) for its
  tests (spec requirement 7 allows it in test and story files
  only).
  Package names are `@guia-la/widgets-<id>`. Each package also ships
  `locales/{en,pt-BR,es,fr,nl,de}.json` for its declared strings,
  with keys under `widgets.<id>.`.
- **Files (exist, edit):** `pnpm-workspace.yaml` (adds
  `packages/widgets/*`; `packages/*` does not match nested widget
  packages), `pnpm-lock.yaml` (from install, separate commit),
  `apps/storybook/.storybook/main.ts` and
  `apps/app/.rnstorybook/main.ts` (story globs gain
  `packages/widgets/*/src/*.stories.tsx`; both today match only
  `packages/ui/src/**/*.stories.tsx`),
  `tools/i18n-check/i18n-check.mjs` and its test (today it reads only
  `apps/app/src/i18n/locales/*.json`; this unit extends it to also
  validate `packages/widgets/*/locales/*.json`). No hand-authored app
  catalog files change here. Widget strings live in each widget
  package's `locales/{en,pt-BR,es,fr,nl,de}.json`. The generator emits
  merged catalogs under `apps/app/src/generated/` in 06-4a, never into
  the hand-authored catalogs.
- **Red test first:** one consumer test per widget imports the
  package by name, asserts the sentinel export and renders loading,
  empty, error and offline states through `packages/testing`
  (`renderWithTheme`). It fails before the packages exist. A second
  test covers declared string keys. Every declared key exists in
  the widget's own `locales/{en,pt-BR,es,fr,nl,de}.json` records.
  A missing key fails this test, compose in 06-4a, and
  `i18n:check`. The `i18n-check` extension is red first: commit a
  failing test showing a widget locale file missing a declared key
  (under `widgets.<id>.`) passes `i18n:check` today, quoting that
  red run, then extend `tools/i18n-check/i18n-check.mjs` so the same
  missing key fails `i18n:check` naming the widget, key and locale.
  Compose implements the collision check in [spec requirement 6](spec.md).
- **Green proof:** `pnpm test`, `pnpm i18n:check`,
  `pnpm lint:bounds`, `pnpm storybook:build`. The 06-5 boundary
  lint is already on the main branch, so the existing lint and
  check steps in CI gate these packages in this PR. Screens use
  `EmptyState`, `ErrorState`,
  `Skeleton` and `OfflineBanner` from `packages/ui/src/index.ts`.
- **Visual baselines (06-2a and 06-2b):** generate and commit the new
  story baselines and obtain owner approval before merge, following
  the [visual baseline procedure](../../../tools/visual-check/README.md#updating-baselines).
- **06-2b (depends on 06-1 and merged 06-2a):** the same file set and
  tests for `packages/widgets/local-services/`,
  `packages/widgets/trails/` and `packages/widgets/guides/` only.
  It reuses the workspace glob and story patterns from 06-2a. Its
  lockfile update is a separate commit in that PR.
- **Risk:** The existing Places journey at
  `apps/app/src/app/[locale]/places/` uses fixture data through
  `apps/app/src/data/destination.ts`. The placeholder `places`
  widget sits beside it under the visible widget namespace at
  `/<locale>/widgets/places`. The existing journey at
  `/<locale>/places` stays untouched until Phase 08 cuts
  `/<locale>/places` over. 06-2a does not remove or rewire it.
- **Governance:** the workspace glob plus lockfile in 06-2a and the
  06-2b lockfile update are eligible under D-25(b), settled in each
  implementation PR when its license, maintenance and `pnpm audit`
  checks pass. Package names are settled as `@guia-la/widgets-<id>`.

### 06-3 Destination manifests and build profiles (depends on 06-1)

- **Divergence:** Extend the 06-1 destination validator and add the profile helper in `packages/widget-sdk/src/destination.ts`.
- **Files (new):** `destinations/cotijuba/destination.ts`,
  `destinations/serra/destination.ts`, `profiles/cotijuba-web.ts`,
  `profiles/serra-web.ts`, `profiles/flagship.ts`. Each destination
  file is `destinations/<slug>/destination.ts`, the source of truth
  for widget selection. Each is thin data through
  `defineDestination` and the profile helper from 06-1.
- **Files (exist, read and cross-check):**
  `packages/fixtures/cotijuba/destination.json` and
  `packages/fixtures/serra/destination.json`,
  `packages/core/src/domain.ts` (`destinationSchema`, `UI_LOCALES`),
  `apps/app/src/config/env.ts` (`appVariantSchema`,
  `destinationForVariant`).
- **Red test first:** validator tests from 06-1 gain cases: unknown
  widget id, duplicate route pattern, and undeclared capability.
  Each fails naming the file and value. Test the validator directly
  with destination slug and locale mismatches against
  `packages/fixtures/<slug>/destination.json`, naming both files.
- **Green proof:** validator tests plus a union test. The flagship
  set equals the computed union of the two destination sets. Profile
  ids equal the `APP_VARIANT` values in
  `apps/app/src/config/env.ts`.
- **Risk:** Two files carry destination data. The settled rule is
  that `destination.ts` decides widget selection and the fixture
  JSON keeps content, with compose failing on slug or locale
  disagreement. `apps/app/app.config.ts` and
  `apps/app/src/config/env.ts` only read the selected profile, so
  `destinationForVariant` cannot drift from widget selection
  silently.

### 06-4a Generator core `tools/compose` (depends on 06-2a, 06-2b, 06-3)

This unit lands the generator only. No committed app file imports
its output yet. That order keeps the app import behind the boundary
and assertion units (06-5 and 06-7).

- **Files (new):** `tools/compose/compose.mjs`,
  `tools/compose/compose.test.ts`. The tool writes outputs under
  `apps/app/src/generated/` (registry, per-profile manifest JSON, and
  merged catalogs per locale built from widget `locales/*.json` with
  keys under `widgets.<id>.`; it never writes the hand-authored
  catalogs in `apps/app/src/i18n/locales/`) and
  `apps/app/app.config.generated.js` (plain JavaScript composed
  config, beside `app.config.ts`). Route stubs go under
  `apps/app/src/app/[locale]/(widgets)/widgets/<id>/`, so the URL is
  `/<locale>/widgets/<id>`, keyed off each widget's
  `routes[].pattern`. Tests write outputs to a temporary directory.
- **Files (exist, edit):** root `package.json` (scripts `compose`
  and `compose:check` only). The `check` chain change is in 06-4b.
- **Red test first:** generator unit tests over plain-object inputs:
  unknown widget id fails naming id and file; a missing widget
  package fails naming the package; a duplicate route pattern
  fails; a generated route pattern that would collide with a
  hand-written route (including `/<locale>/places`) fails naming the
  pattern and the hand-written route, so generated patterns never
  collide with hand-written routes; a widget string missing one
  locale fails naming widget, key and locale. Compose also fails on
  destination slug or locale mismatches against fixture content,
  naming both files (the validator is tested directly in 06-3).
  The missing locale case uses each widget's own
  `locales/{en,pt-BR,es,fr,nl,de}.json`, merged by the generator into
  merged catalogs under `apps/app/src/generated/`. A missing key also
  fails `i18n:check` after the 06-2a extension. The
  serra-web registry text contains no `tides` import. The flagship
  registry contains all six imports. Those expected sets are literal
  in the tests. They are not read from compose manifest JSON. The
  checksum changes when an input version changes. `--check` fails
  after a hand edit to generated output already on disk in the same
  tree (the 06-4a unit case in both branches, and clean checkout
  drift only in the committed branch. See 06-4b). One integration test runs
  the real manifests into a temporary directory. A transition test
  composes `cotijuba-web` and then `serra-web` into the same
  temporary generated tree. It uses no manual cleanup between
  composes. The second output has no tides, transport, or
  local-services import or stub. It has trails and guides.
- **Green proof:** `pnpm compose --profile serra-web`,
  `pnpm compose --check`, `pnpm test`. That pair is the unit
  sequence in a temporary tree. It is not the 06-4b branch order
  for a clean checkout, which 06-4b and 06-8 state separately.
- **Loading TS inputs:** manifests and widget manifests are TypeScript.
  A plain `.mjs` tool cannot import them without a loader. The first
  candidate reuses the repo precedent in
  `tools/d1-parity/ts-resolve.mjs` through `node --import` in the
  root script. The fallback is running the generator under Vitest,
  as `pnpm api:generate` does for `packages/contracts`. The red
  integration test pins whichever mechanism is chosen. No new loader
  dependency without the owner (D-24 stop list).
- **Node entry points:** Each widget keeps its manifest in
  `src/manifest.ts` and re-exports it from `src/index.ts`. Compose
  loads the manifest directly so Node does not load the screen or its
  Expo dependencies. The existing `ts-resolve.mjs` hook also resolves
  the relative `.js` specifiers in the profile and SDK sources to
  their `.ts` files.
- **Risk:** Composed config would collide with the self-contained
  rule in `apps/app/app.config.ts` (spec Contradictions) if it were
  TypeScript or inlined. The settled mechanism avoids both: plain
  JavaScript in `app.config.generated.js` beside `app.config.ts`,
  required from it, with nothing generated inlined into the
  hand-written file. 06-4b wires that file in. One output directory
  serves all three profiles. The transition test above pins stale
  output removal.

### 06-4b App wiring of generated output (depends on 06-4a, 06-5, 06-7)

App typecheck composes cotijuba-web only when the generated registry is absent, covering recursive hooks while preserving an existing profile.

This unit may be developed on a stacked branch earlier. It merges
only after 06-4a, 06-5, and 06-7 have merged. The boundary lint and
the assertion script are then on the main branch before any app
file imports the generated registry. This unit also lands the
per-profile CI steps for its generated output (branch order, scratch
export, exclusion assertion, and artifact uploads) in the same PR,
so the first generated destination builds are gated in CI from
this PR on. Unit 06-8 adds only the Chromium provisioning, the
rendered 404 spec, and the switcher smoke on top of those steps.

- **Branch picked (06-4b): git-ignored generated output.** The phase
  page puts generator output in a git-ignored directory regenerated
  in CI (`planning/src/phases/phase-06.md:50`), and spec requirement
  5's contradicts note records that as the phase-page position. So
  generated output under `apps/app/src/generated/`, the route stubs
  under `apps/app/src/app/[locale]/(widgets)/widgets/`, and
  `apps/app/app.config.generated.js` are git-ignored, the root
  `check` chain composes the default `cotijuba-web` profile first,
  and there is no committed-output drift case or pre-write
  `compose --check` step in this branch. The `.prettierignore`
  entries for the generated paths are part of this pick: compose
  output is deterministic machine output, and formatting it would
  make on-disk output differ from a fresh compose. The real
  cotijuba-to-serra export transition proof (06-7 note) runs on
  this branch: compose `cotijuba-web`, export with external source
  maps to a clean scratch directory, assert; then compose
  `serra-web` in the same tree with no manual cleanup, export to a
  new clean scratch directory, assert again.
- **Divergences found by the real export proof (06-4b):** the first
  real cotijuba export failed three ways, none of them covered by
  the unit tests above. (1) Metro does not resolve widget-sdk's
  `./definition.js` specifiers to its `.ts` sources, so
  `apps/app/metro.config.js` gained a resolver fallback retrying a
  failed `.js` specifier as `.ts` (the same mapping the Node loader
  hook applies for compose). (2) Generated route stubs read and validate the
  route locale, bind the app translator to that locale, and pass
  it with the empty state to each widget screen. (3) Stubs carried no
  `generateStaticParams`, so static export emitted only literal
  `[locale]` template pages; the compose stub template now exports
  per-locale static params from the required-locale list. The
  assertion script also learned Expo's root-absolute
  `sourceMappingURL` refs (`/_expo/...`), which resolve against the
  export root. All three profile exports pass the assertion script
  on this branch (cotijuba, then serra in the same tree with no
  manual cleanup, then flagship).

- **Files (new):** `tools/ci-widgets/workflow.test.ts`, following
  `tools/ci-e2e/workflow.test.ts`. It pins only the per-profile
  exclusion steps added in this unit. Unit 06-8 extends the same
  file for its Chromium and Playwright steps.
- **Files (exist, edit):** root `package.json` (the `check` chain
  gains one branch-picked first step, before lint, typecheck, and
  tests. Committed branch: `compose --check` for the default
  cotijuba-web profile first, with no compose write before it in
  the chain. Ignored branch: a compose step for that default
  profile first, matching the current `export:web` variant),
  `apps/app/package.json` (six widget workspace dependencies,
  following the existing `@guia-la/*` deps. All six exist after
  06-2a and 06-2b), `apps/app/app.config.ts`
  (requires the plain JavaScript `app.config.generated.js` beside
  it. Nothing generated is inlined into this hand-written file),
  `.gitignore` (generated output, only if the
  git-ignored branch is picked), `.github/workflows/ci.yml` (in
  both branches: the per-profile steps in the workspace job, in
  the branch order above. Per profile: compose, post-compose
  `compose --check`, export with external source maps to a clean
  scratch directory outside `apps/app/dist`, run the exclusion
  assertion, upload the assertion report and that profile's
  manifest JSON on every run for each file that run produced,
  and upload the export logs only on failure. The existing S1,
  bundle scan, and credentials steps stay before these steps and
  unchanged. In the committed branch
  a pre-write `compose --check` for the committed default profile
  runs first on the clean checkout, before any compose write in
  the job. Only in the git-ignored branch: a compose step before
  each existing `pnpm export:web` step in the a11y and e2e jobs,
  which export in clean runners. The workspace job needs no other
  new compose step for its S1 export, because its `pnpm check`
  run gains the compose-first step above in the same job and the
  generated tree persists across steps in that job),
  `scripts/visual.sh` (only in the git-ignored branch: compose the
  default profile inside the container, before its
  `pnpm export:web` step at line 96, which runs on a clean bind
  mount with no committed output. That script is the visual job
  entry point, so the a11y and e2e workflow steps alone do not
  cover it),
  `apps/app/src/app/index.tsx`
  (home lists included widget cards from the registry, below the
  existing locale picker. Flags filter these cards in 06-6),
  `apps/app/src/i18n/index.ts` (wires the merged catalogs generated
  under `apps/app/src/generated/` into the app catalogs at runtime.
  The hand-authored catalogs in `apps/app/src/i18n/locales/` are not
  rewritten by the generator).
- **Red test first (branch-picked, never both cases in one
  branch):** add a test that imports the generated registry, then
  use the red case for the picked branch only. Clean tree means a
  fresh worktree with dependencies installed and generated state
  only as the branch source provides it.
  - Committed branch: a missing-module case proves nothing
    here, because this unit commits the generated output that
    the clean tree will carry. No earlier unit commits that
    output: 06-4a lands only the generator and its tests write
    to temporary directories. So first, as a separate
    preparation step in a scratch tree at 06-4b's separate
    `apps/app/package.json` dependency commit, run
    `pnpm install` there and generate the baseline with
    `pnpm compose --profile cotijuba-web`, before adding
    the red test and separate from the final pre-write
    drift check. That commit is eligible under D-25(b), settled in
    this PR when its license, maintenance and `pnpm audit` checks
    pass (see Governance below). The install links the six widget workspace
    packages into `apps/app/node_modules/@guia-la`, so
    imports in the generated registry resolve under lint
    and typecheck. Then capture the
    baseline there: plant stale output as supporting
    behavioral evidence (hand edit one generated file in the
    scratch tree, or change one input without regenerating
    that generated output), then run `pnpm check` there, with no
    `compose --check` step in the chain yet and before
    `tools/compose/check-chain.test.ts` exists. It passes lint,
    typecheck, and tests on the stale output. Quote it as
    supporting evidence only. That ordering matters: once the
    test exists, the workspace discovers it under
    `tools/**/*.{test,spec}.ts` (`vitest.config.ts:45`) and
    `pnpm check` runs `pnpm test` (`package.json:41`), so
    `pnpm check` would fail on the red test rather than pass.
    Revert the stale plant, then commit a failing regression
    test for drift in the check chain, alone and before any
    root `package.json` edit:
    `tools/compose/check-chain.test.ts` asserts that the root
    `check` script starts with `compose --check` for the default
    cotijuba-web profile, before lint, typecheck, and tests and
    before any compose write in the chain. Run it on the
    unchanged chain. It fails naming the missing first step.
    Quote that red run; the baseline passing `pnpm check` on
    that dependency commit is never called the red test. Then
    re-plant the same stale output, add the home import work
    and the check-first step. The
    regression test turns green, and the same stale tree run
    now fails at `compose --check`, naming the first differing
    file, before lint, typecheck, and tests. Quote the hash or
    git diff of the stale file before and after the failed run:
    it is unchanged, because the check writes only to a
    temporary location and no compose write ran before it. Then
    regenerate the committed output as a separate step, and the
    chain passes.
  - Git-ignored branch: the clean tree has no generated output.
    Run `pnpm check` with the home import present and no compose
    step in the chain yet. It fails naming the missing generated
    module. Quote that red run. Then add the compose-first check
    step. The same clean tree run composes the default profile
    first and passes. That pair proves the import and the check
    step land together. No committed drift case exists in this
    branch. Its `--check` case is the 06-4a unit case: hand edit
    output just written in the same tree, then `--check` fails.
    Workflow case (both branches): commit
    `tools/ci-widgets/workflow.test.ts` alone first, before any
    `ci.yml` edit in this unit. It parses `ci.yml` and pins the
    per-profile steps above in their branch order, the scratch
    directories outside `apps/app/dist`, the report and manifest
    JSON uploading on every run for files produced, with export
    logs only on failure, and the unchanged S1 step placed before
    the new steps. Run it
    before the workflow edit. It fails naming the first missing
    step. Quote that red run, then edit the workflow. The same
    test turns green with the steps in their picked branch order.
- **Green proof:** committed branch: `pnpm check` from a clean
  tree runs `compose --check` first (no write before it), then
  passes lint, typecheck, and tests, with the regenerated
  committed output in its own commit. Ignored branch: `pnpm check`
  from a clean tree composes the default profile first, then
  passes lint, typecheck, and tests. The 06-7 real export proof,
  run on the stacked branch, is quoted in this PR body. It is
  local evidence here. This PR repeats the same cotijuba then
  serra sequence in CI through its new per-profile steps, with
  no manual cleanup between profiles. Only that CI run counts
  as CI proof for the generated builds this PR merges.
- **Risk, riskiest step of the phase:** the two branches fail in
  opposite orders, and one shared order breaks one of them. If
  generated output is committed and a compose write runs before
  the check, regeneration overwrites the stale committed files
  the check needs to detect, and drift passes silently. The
  check-first step above is the fix in that branch. If generated
  output is git-ignored, a clean clone cannot typecheck or test
  until compose runs, exports in clean runners (a11y, e2e, and
  the visual script) fail the same way, and the compose-first
  check step plus the workflow and visual script compose steps
  above are the fix. They land in this PR, with the import. No
  existing CI job then exports, typechecks, or tests a clean
  tree without the branch step first. CI runs the branch order
  per profile in this PR, one at a time, because one output
  directory serves all profiles. Unit 06-8 retains those steps
  and adds its Playwright invocations on top of them.
- **Governance:** `apps/app/package.json` widget dependencies change
  the lockfile. That commit is separate and is eligible under
  D-25(b), settled in this PR when its license, maintenance and
  `pnpm audit` checks pass. The workflow edit in this unit (both branches) is a
  governance file change, with the same approval rule as 06-8.

### 06-5 Boundary enforcement (depends on 06-1)

- **Files (exist, edit):** `eslint.config.js` (new blocks for
  `packages/widgets/**` and for app-to-widget imports, following the
  existing `packages/contracts` and `packages/api-client` blocks,
  plus the existing `no-restricted-syntax` selectors in
  `eslint.config.js` for `require()`, `import()` and `import()`
  types, extended for widget packages so the dynamic-import test
  case fails lint),
  root `package.json` (script `lint:bounds`). The existing
  `i18n/no-user-facing-literal` block in `eslint.config.js` gains
  `packages/widgets/*/src/**/*.{tsx,jsx}` files, matching its
  `packages/ui/src/**/*.{tsx,jsx}` entry. The same test and story
  exclusions apply. The glob must reach each planned
  `packages/widgets/<id>/src` layout.
- **Files (new):** `tools/eslint-rules/widget-boundary.test.ts`,
  following `tools/eslint-rules/package-boundary.test.ts` (Linter API
  over fixture source strings, no scratch files in the tree).
- **Red test first:** fixture sources with a widget-to-widget import,
  a deep import into another widget, an app import of a widget
  outside `generated/`, a wildcard re-export and a dynamic
  `import()` of a widget. Each fails with file and line. Allowed
  imports from requirement 7 pass. Scope cases (requirement 7):
  a same-widget `./screen` import from a test file and from a
  story file passes, an `@guia-la/testing/render` import from a
  test file passes, a relative import into another widget from a
  test file fails, and a production file importing
  `@guia-la/testing` fails.
- **Green proof:** `pnpm lint:bounds` clean on the real tree,
  `pnpm lint` clean, rule tests green. This unit merges before
  06-2a, the first widget packages. The widget paths are fixed in
  the spec, and the rule tests use fixture source strings, so no
  widget package needs to exist yet. The ESLint blocks then run
  in the existing `pnpm lint` and `pnpm check` steps on the main
  branch, so CI gates the widget packages from their first PR.
  No workflow edit is needed to activate this gate.
- **Risk:** `@guia-la/map` in the allowlist does not exist yet
  (spec Contradictions). The rule must not fail on a package that
  is absent, and must not quietly allow `@guia-la/fixtures` unless
  the owner amends the allowlist. Dependency-cruiser is not added.
  Boundary enforcement is ESLint only for v1. Unit 06-5b is dropped
  unless a gap is found. Record the deviation from
  `planning/src/phases/phase-06.md:75` in the PR.

### 06-6 Runtime flags client (depends on 06-4b)

This unit filters and reorders cards only. It does not build
destination selection, theme changes, or reload persistence. Those
belong to unit 06-6b.

- **Files (new):**
  `apps/app/src/lib/widget-flags.ts`,
  `apps/app/src/lib/widget-flags.test.ts`. The provider interface
  sits beside the existing fixture seam in `apps/app/src/data/`.
- **Files (new, fixture provider):**
  `apps/app/src/data/flag-fixture.ts`. Phase 06 uses this fixture
  provider with the same shape as the existing flag surface:
  `destinationDataSchema.flags` in
  `packages/contracts/src/destination.ts` is a record of booleans,
  served by `GET /v1/destinations/:slug` in
  `apps/api/src/routes/v1/destinations.ts`. Phase 06 defines no new
  endpoint. Phases 07 and 08 reconcile the fixture provider with
  that served shape.
- **Files (exist, edit):** `apps/app/src/app/index.tsx` (applies
  flags to the card list from 06-4b).
- **Red test first:** `applyWidgetFlags` over the generated registry
  shape: a flag hides an included widget; a flag reorders included
  widgets; `{"tides": true}` against the serra registry logs the
  unknown id once and returns the registry unchanged; an unknown id
  never throws. Provider tests use the shipped fixture provider
  and a fixture double.
- **Green proof:** `pnpm test`. The hostile-fixture screenshot is
  gate evidence collected in 06-8, not a unit test here.
- **Risk:** Scope creep into a real API client. Phase 07 code
  already ships `packages/api-client`
  (`packages/api-client/src/client.ts`) in this tree, and the flag
  surface already exists as `destinationDataSchema.flags` served by
  `GET /v1/destinations/:slug`. Settled: 06-6 ships the fixture
  provider only, in that same shape, with no new endpoint. Phases 07
  and 08 reconcile the fixture provider with the served shape.

### 06-6b Flagship destination switcher

- **Scope:** A web-only switcher demo is in scope in this phase.
  The choice persists in `localStorage`. A `?d=<slug>` URL parameter
  wins over `localStorage`. D-07 stays `proposed` and is not
  upgraded here. The native picker waits for Phase 10. It is not
  built or decided here.
- **Files (new):** `apps/app/src/lib/destination-switcher.ts`
  (selection and persistence interface. The storage adapter uses
  `localStorage`, and a `?d=<slug>` URL parameter wins over it),
  `apps/app/src/lib/destination-switcher.test.ts`,
  `apps/app/e2e/destination-switcher.spec.ts`. Picker labels are
  app strings: keys are added to all six catalogs in
  `apps/app/src/i18n/locales/`.
- **Files (exist, edit):** `apps/app/src/app/index.tsx` (picker UI,
  selected destination theme, and cards for the selected
  destination from the union registry. Flags from 06-6 then filter
  within that set), `playwright.e2e.config.ts` (this spec is
  excluded from the default e2e projects, which serve
  `apps/app/dist`. A dedicated invocation serves the flagship
  scratch export for this spec only. Default serving for existing
  specs is unchanged. Before coding, this unit names the URL the
  picker leaves in the address bar after a switch, because the
  smoke reloads at that URL. If an exported HTML file exists for
  it, the existing extensionless serving covers the reload and no
  serving change lands here. If none exists, this unit lands the
  serving change it needs (the opt-in fallback mechanism specified
  for 06-8 in spec requirement 9a, or another named mechanism),
  with a red server test at that exact URL, and enables it in this
  dedicated invocation. 06-8 then reuses that change instead of
  landing it again).
- **Red test first:** unit tests fail before the module exists:
  selecting Serra from the flagship union returns only the Serra
  set and the Serra theme choice; a Serra value in `localStorage`
  is read back on a fresh init, as after a reload; a `?d=serra`
  parameter wins over a `localStorage` cotijuba value; a missing or
  unknown persisted value falls back to the current flagship
  default in `apps/app/src/config/env.ts`. The Playwright spec fails before
  the picker exists: on the flagship scratch export it switches
  Cotijuba to Serra, checks cards and a theme token change, reloads
  the page, and checks Serra persists. The reload is a direct load
  of the address bar URL at that moment, not a navigation from
  inside the app. If that URL needs the serving change above, its
  red test (a direct request at that URL with no exported HTML
  file) is committed before the serving change.
- **Green proof:** `pnpm test`, `pnpm typecheck`, `pnpm i18n:check`,
  and the new Playwright spec green against the flagship scratch
  export, including the direct reload at the post-switch URL.
  Screenshots are evidence, not the proof. This unit proves the
  smoke locally. Its CI run lands in 06-8, under that unit's
  Chromium provisioning in the workspace job. This unit does not
  claim CI proof for the switcher.
- **Risk:** A static web export has no locale or destination segment
  today. `localStorage` persistence and the `?d=<slug>` parameter
  must work in that export. Neither needs a new dependency.
- **Governance:** D-07 status is copied as `proposed`. No status
  change lands in this unit.

### 06-7 Exclusion assertions (depends on 06-4a)

This unit merges before 06-4b. The script reads authored inputs and
export directories. It does not import app code. Its real export
proof runs on the stacked 06-4b branch and is quoted in the PR body.

- **Files (new):** `tools/assert-exclusion.mjs`,
  `tools/assert-exclusion.test.ts`. The rendered 404 journey is not
  in this unit. Its Playwright spec lands in 06-8, after the app
  wiring it renders against. See spec requirement 9a.
- **Files (exist, precedent only):**
  `tools/bundle-scan/bundle-scan.mjs` (walk, text sniffing, exit
  codes 0, 1 and 2, findings name file and rule, never content).
- **Export rule for every run in this unit:** source-mapped exports
  go to separate clean scratch directories outside `apps/app/dist`.
  No run in this unit writes a source-mapped export to
  `apps/app/dist`.
- **Red test first:** tests build tiny temporary export trees:
  an excluded sentinel in a JS chunk fails; an excluded sentinel in
  a source map fails; an excluded package path in map `sources`
  fails; a missing included sentinel fails; HTML under an excluded
  route prefix fails for one locale; a missing included locale page
  fails; an empty directory fails as exit 2, never a pass.
  Expected set cases: the test derives each profile set from the
  authored destination manifests and profile definitions. It pins
  the derived sets to literal sets from spec.md (Cotijuba includes
  places, transport, tides, local-services. Serra includes places,
  trails, guides). A compose manifest JSON that disagrees with the
  independent sets fails, even if an export matches that JSON.
  Coverage cases: a JS chunk with no checked source map fails; a
  JS chunk outside the scanned set fails; a partial map set fails.
- **Green proof:** `pnpm test` for the tools project. A real
  transition proof quoted in the PR body: compose `cotijuba-web`,
  export with external source maps to a clean scratch directory,
  assert; then compose `serra-web` in the same tree with no manual
  cleanup, export to a new clean scratch directory, assert again.
  File assertions in this unit do not claim the rendered 404
  journey. That spec and its CI run belong to 06-8. This transition
  proof is local evidence in this unit. Unit 06-4b repeats the
  same cotijuba then serra sequence in the workspace job in CI,
  with no manual cleanup between profiles, in the same PR that
  first imports generated output in the app. Only that CI run
  counts as CI proof for a generated build. The committed
  assertion tests in this unit already run in CI under `pnpm test`
  from this PR on.
- **Risk:** Sentinel strings must survive into source maps. If Metro
  drops an unused sentinel export, the included-present check fails
  on a correct build. The registry and route stubs must reference
  each widget, which requirement 5 already forces through static
  imports. The transition proof pins this on real exports, not only
  on fixtures.

### 06-8 CI wiring and DEMO-06-1 (depends on 06-4b, 06-5, 06-6, 06-7)

The demonstration in this unit needs 06-5 (boundary lint), 06-6
(hostile flag evidence), and 06-7 (assertion script).
It also needs 06-6b, which is in scope: the switcher smoke runs in
CI in this unit. The per-profile exclusion steps already landed in
06-4b. This unit retains them and adds Chromium provisioning, the
rendered 404 invocations, the switcher invocation, and the
DEMO-06-1 runs.

- **Files (exist, extend):** `tools/ci-widgets/workflow.test.ts`
  (created in 06-4b for the per-profile steps, following
  `tools/ci-e2e/workflow.test.ts`, static parse of `ci.yml`).
- **Files (new):**
  `apps/app/e2e/widget-excluded-route.spec.ts` (rendered 404 proof,
  spec requirement 9a), following the unknown route journey in
  `apps/app/e2e/journeys.spec.ts`.
- **Files (exist, edit):** `.github/workflows/ci.yml` (the
  workspace job is the chosen gate job, per spec requirement 11.
  It gained the per-profile steps in 06-4b (retained below) and
  gains Chromium provisioning before the first Playwright step in
  this unit. A new job replaces it only on
  the measured timeout trigger in spec requirement 11, in this
  same PR, with its own Chromium provisioning and a Fast gate
  `needs` entry), `playwright.e2e.config.ts`
  (the excluded-route spec is excluded from the default e2e
  projects, which serve `apps/app/dist`. Dedicated invocations
  serve one scratch export at a time for this spec and the 06-6b
  switcher spec. Each dedicated invocation
  names its scratch root and enables the fallback serving below.
  If 06-6b already added that exclusion and invocation, this unit
  reuses and extends them),
  `tools/story-server/story-server.mjs` (the opt-in fallback in
  spec requirement 9a. Skipped only if 06-6b already landed the
  same change for its reload URL, in which case this unit reuses
  it and adds only the excluded-route cases to its test),
  `tools/story-server/story-server.test.ts` (red test first for
  the fallback, see the fallback bullet below).
  Root `package.json` does not gain a flagship export script.
  Per-profile scratch exports are workflow steps, described below.
  Serving for the excluded routes is owned in this unit (see the
  fallback bullet below), not by the export root change alone.
- **Keep unchanged:** `pnpm export:web` has no `-s external`. It
  writes `apps/app/dist`. CI runs `pnpm s1 && pnpm bundle:scan`
  against that directory
  (`.github/workflows/ci.yml:145-154`). The bundle scan rejects
  `.map` files (`tools/bundle-scan/bundle-rules.mjs:305-310`).
  Adding `-s external` to `export:web` would fail that scan.
  `scripts/s1-assert.sh`, `pnpm credentials:check`, and
  `pnpm a11y:app` keep reading `apps/app/dist`. Every
  source-mapped evidence export, for Cotijuba, Serra, and flagship,
  goes to its own clean scratch directory outside `apps/app/dist`.
  Each scratch export also uses its own `TMPDIR` under that directory.
  A shared Metro cache reused the flagship Expo runtime settings in a
  Serra export even though compose emitted the Serra registry and routes.
  The `export:web:serra` script is also unchanged.
- **Fallback serving (spec requirement 9a), red test first:**
  commit the new cases in `tools/story-server/story-server.test.ts`
  before any server edit. Cases use a temporary root. With the
  fallback enabled and a root `+not-found.html`: a request for an
  extensionless route with no exported file returns that file with
  status 404 and an HTML content type, at the requested URL. An
  extensionless route with its own exported `.html` file still
  returns its own file. A missing `.js` path still returns the
  plain 404 and never the fallback file. With the fallback
  disabled, the same extensionless request returns the plain 404
  as today. With no root `+not-found.html` file, the plain 404
  stands even when enabled. Quote the red run (the first case
  fails on the current plain response at
  `tools/story-server/story-server.mjs:80-82`). Then edit the
  server and turn the cases green. Default serving stays off, so
  the Storybook, a11y, visual, and default e2e servers keep
  today's behavior. The Playwright spec then loads each excluded
  route URL directly with `page.goto`, asserts the address bar
  still shows the requested URL, and checks the branded title,
  description, and way back. It never clicks from another page to
  reach the route.
- **Chromium provisioning (workspace job):** before the first
  Playwright step, resolve the pinned Playwright version, cache
  `~/.cache/ms-playwright` by that version, and run
  `pnpm exec playwright install --with-deps chromium`, copying
  the e2e job steps at `.github/workflows/ci.yml:268-277`. The
  workspace job has no install or cache step today, and the a11y
  job install at line 208 does not help, because that job is not
  in the Fast gate `needs` list and runs in a separate runner.
- **Steps per profile, in order (branch-picked per 06-4b, added
  in 06-4b and retained here):** committed branch first:
  `compose --check` for the committed
  default profile on the clean checkout, before any compose write
  in the job. That pre-write check is the drift proof. Then per
  profile: compose, then `compose --check` for that profile
  against the output just written, as separate per-profile
  evidence (it counts toward the phase requirement that
  `compose --check` pass for all three profiles, and it is not
  drift proof), export with external source maps (`-s external`)
  to a clean scratch directory for that profile, run the
  assertion script against that scratch directory, upload the
  assertion report and that profile's manifest JSON on every
  run for each file that run produced, and upload the export
  logs only on failure. Ignored
  branch: no pre-write check and no committed-drift claim. Per
  profile: compose, then `compose --check` for that profile
  against the output just written, export, assert, upload the
  report and manifest JSON on every run for files produced and
  the logs only on failure, in that order, so `compose --check`
  still passes for all three profiles
  (`planning/src/phases/phase-06.md:212`). Profiles run one at a
  time, because all profiles share one generated directory
  (06-4b), in cotijuba, serra, flagship order, with no manual
  cleanup between the destination profiles. That sequence, added
  in 06-4b, repeats the 06-7 transition proof in CI on every run
  from 06-4b on. The destination profiles also
  run this unit's rendered 404 Playwright spec, in its dedicated
  scratch invocation with the fallback enabled, against their
  scratch exports. The flagship profile runs the 06-6b switcher
  smoke in its dedicated scratch invocation.
  The existing S1, bundle scan, and credentials steps stay
  separate, unchanged, and before these new steps in the
  workspace job, so they keep reading the default export and
  default generated tree. This unit owns the rendered 404 journey
  test and its serving change. File assertions in 06-7 do not
  claim it.
  Direct-load sweep for this serving change: the default e2e
  journeys (`journeys.spec.ts`, `no-js.spec.ts`,
  `backend-down.spec.ts`), the existing `/+not-found` journey,
  the app a11y gate, and the visual pages all load included
  routes with exported HTML files. The serving order in spec
  requirement 9a keeps those files winning, and the fallback
  stays disabled outside the dedicated scratch invocations. No
  other planned journey loads a URL without an exported HTML
  file, except the 06-6b reload case (06-6b owns that URL and
  lands the serving change first only if its URL needs it, see
  that unit).
- **DEMO-06-1, the deliberate-failure demonstration (CI proof
  required):** local runs are supporting evidence only. The gate
  proof is the CI runs quoted by run identifier in this PR's
  evidence (`planning/src/phases/phase-06.md:203,218`). The
  planted import is `import "@guia-la/widgets-tides"` in the
  Serra app shell (`apps/app/src/app/_layout.tsx`). The package
  name is `@guia-la/widgets-<id>`, settled in intent.md. Scratch branches
  off this unit's head, never merge, and never touch this PR
  branch, so the PR head CI run stays valid. CI runs only on
  pull requests and pushes to main
  (`.github/workflows/ci.yml:3-6`), so pushing a scratch branch
  alone starts no run. Each scratch branch is opened as a
  throwaway pull request with this unit's PR branch as its base,
  which triggers CI on a head that already carries the 06-8
  workflow steps. No workflow file changes on a scratch branch.
  - Local supporting runs first: on a scratch branch, run
    `pnpm lint:bounds`. It must fail naming that import (spec
    requirement 7, unit 06-5). Quote that lint failure. Then,
    on the same scratch tree and never pushed, invoke compose
    `serra-web`, export with source maps to a scratch directory,
    and the assertion script directly, with the same arguments
    the workflow step uses and with the lint rule intact: no
    eslint disable comment anywhere. Approval-list item 7
    (`docs/security/APPROVAL-LIST.md:16`) covers weakening a
    required check and gives no local-only exception. The
    assertion must fail naming the tides sentinel or package
    path.
  - CI run A (lint step): open a throwaway pull request from a
    scratch branch with the import and no disable comment. CI
    must fail the Fast gate. The workspace job must fail at its
    `pnpm check` step, naming the import file and line. Quote
    the run identifier, the job name, the step name, and the
    failure excerpt. A red run in any other job only, or at any
    other step, is not this proof.
  - CI assertion evidence, with no suppression: no run, local
    or CI, adds an eslint disable comment, so no required check
    is weakened anywhere. The assertion failure is proved by
    the local direct run above, with the lint rule intact, on a
    real Serra export and by the committed 06-7
    assertion tests (a sentinel in a JS chunk or source map
    fails), which CI runs under `pnpm test` in the workspace job
    check step on every pull request. The assertion wiring in
    CI is proved by the per-profile assertion steps passing
    with those same arguments in the green run below, pinned by
    the workflow contract test. Run A stops at lint, so the
    assertion step never runs in that red run; the three proofs
    above stand in place of a second red CI run past lint. A CI
    run that suppresses the boundary rule to reach the assertion
    step would weaken a required check without owner approval
    (approval-list item 7, `docs/security/APPROVAL-LIST.md:16`).
    It is not part of this plan and is not authorized here.
  - Green run: close the throwaway pull request and delete its
    scratch branch. Then rerun CI on the unmodified 06-8 head
    at the same SHA and quote that run (workspace job and Fast
    gate both successful, by run identifier). The green run
    starts after the revert. Revert means the throwaway pull
    request is closed, the scratch branch is gone, and the head
    itself never carried the planted import.
  Collect the hostile flag screenshot from 06-6 as gate evidence
  here, from the Serra scratch export. Local lint and assertion
  reds, the committed 06-7 assertion tests in CI, and the
  workflow contract test prove their own parts. None of them
  substitutes for CI run A and the green run.
- **Other phase demos, where each is proved:** the misspelled
  widget id and the missing-locale demos
  (`planning/src/phases/phase-06.md:204,206`) are proved by the
  committed generator tests in 06-4a, red first and quoted there.
  Those tests run in CI under `pnpm test` in the workspace job.
  They are not Fast gate red runs and are not claimed as such.
  The hostile flag demo (`planning/src/phases/phase-06.md:205`)
  is proved by the committed 06-6 unit test, also run in CI,
  plus the screenshot collected in this unit from the Serra
  scratch export. The screenshot is evidence in the PR, not a
  gate step. Only DEMO-06-1 carries the CI red and green runs
  above, because only it claims a gate failure.
- **Red test first:** extend `tools/ci-widgets/workflow.test.ts`
  (created in 06-4b for the per-profile steps) with the new cases
  below, committed alone first, before any workflow edit in this
  unit (the story-server fallback test above is committed before
  its server edit, in whichever order the two edits land, and
  each red run is quoted separately). It parses `ci.yml` and
  pins, for the branch picked
  in 06-4b: Chromium version resolution, browser
  cache, and install steps in the chosen gate job, placed before
  the first Playwright step and with no Playwright step before
  them; a compose step per profile (already pinned in 06-4b);
  the branch step order for the retained per-profile steps
  (committed: a pre-write `compose --check` for the committed
  default before any compose step in the job, then per profile
  compose, post-compose `compose --check`, export, assert.
  Ignored: per profile compose, post-compose `compose --check`,
  export, assert, with no pre-write check step claimed);
  profile order cotijuba, serra, flagship
  with no cleanup step between the destination profiles; a
  scratch export step with `-s external` outside
  `apps/app/dist` per profile; the assertion run per profile;
  the 404 spec runs in dedicated scratch invocations with the
  fallback enabled; the switcher smoke run;
  the assertion report and per-profile manifest JSON uploading
  on every run for files produced (not only on failure) and the
  export logs uploading only on failure; the unchanged S1 step
  with no `-s external`, placed before the new per-profile steps
  in the workspace job; and a Fast gate `needs` entry naming the
  chosen
  job (the existing workspace entry, or the new job entry on the
  measured timeout split). Run before this unit's workflow edit,
  the new cases fail naming the first missing new step. Quote
  that red run. Then edit the workflow. The same test turns
  green. A declared step
  is not a proved step: DEMO-06-1 CI run A supplies the failure
  proof for the lint step, the local direct run and the
  committed 06-7 tests in CI supply the assertion failure
  proof, and the green run supplies the pass proof.
- **Green proof:** the workflow contract test and the
  story-server fallback tests pass in CI. DEMO-06-1 CI run A
  (throwaway pull request, workspace job, check step, named
  import) turns the Fast gate red with no check suppressed,
  and the green CI run rerun on the unmodified head after the
  throwaway pull request is closed and its scratch branch is
  deleted follows the revert, all quoted by run identifier. The rendered 404 spec
  passes against both scratch destination exports, in its
  dedicated invocations, at the original requested URLs. The
  switcher smoke passes in CI.
- **Risk:** The workspace job timeout is 15 minutes
  (`.github/workflows/ci.yml:42-45`). Three composes, three web
  exports, two Playwright invocations, and a Chromium install
  may not fit. The per-profile steps alone were first measured
  in 06-4b. Measure the first full run in this unit. Only that
  measured overrun triggers the split job in spec requirement 11,
  with the same provisioning and a Fast gate `needs` entry in this
  same workflow PR. The browser cache bounds the install cost
  on later runs.
- **Governance:** `.github/workflows/` is a governance file.
  Recorded owner approval before merge, or the D-24 conditions with
  two senior `VERDICT: MERGE` verdicts at the exact head.

### 06-9 Native one-module spike S5 (depends on 06-4a; blocked)

- **Status:** Recorded as blocked in this phase. Run it later. It
  stays blocked until `extra.eas.projectId` is set in
  `apps/app/app.config.ts` (`eas init` was pending on 2026-12-12) and a native build
  route is available. `EXPO_TOKEN` exists as a GitHub secret (created
  2026-12-12), but that alone is not a build route and does not mean
  S5 is ready. No cloud spend without the owner under D-08. Update
  2026-12-15 (#96): the project ID is set and EAS builds run. S5 has not
  run; it still depends on 06-4a and owner approval of any cloud build.
- **Files (new):** `docs/spikes/S5-native-exclusion.md`. The note
  records the blocker, what unblocks it, and the later run steps.
- **Files (exist, scratch branch only, when it runs):**
  `apps/app/package.json` (generated `expo.autolinking.exclude` for
  one module). Prebuild output folders are not committed.
- **Red test first (when it runs):** Before the change, `npx
  expo-modules-autolinking resolve` output contains the spiked
  module. That recorded output is the failing baseline the spike
  must flip.
- **Green proof (when it runs):** After the generated exclusion, the
  resolve output no longer contains the module. Diffs of
  `settings.gradle`, `Podfile.lock` and `AndroidManifest.xml` (or
  their absence) are quoted in the spike note. No general mechanism,
  no shipped config.
- **Risk:** No placeholder widget has a real native dependency. The
  spike branch declares one existing Expo package already in
  `apps/app/package.json` as the spiked widget dependency, on the
  scratch branch only. The gate accepts a recorded blocker
  (`planning/src/phases/phase-06.md:220`).

### 06-10 Documentation and evidence (depends on 06-8 and the 06-9 outcome)

- **Files (new):** `docs/widget-authoring.md`.
- **Files (exist, edit):** `planning/decisions.md` (D-06 evidence
  entry only, status unchanged, recording the blocked S5 spike),
  `docs/human-todo.md` (the blocked spike, to run later).
- **Red test first:** No behaviour test. The red step is running the
  guide commands as written before they are documented, in the
  branch order from 06-4b: committed branch, check from a clean
  state before any compose write, then compose each profile,
  export, and assert. Ignored branch, compose each profile from a
  clean state first, then export and assert. Undocumented steps
  taken during the run become guide steps.
- **Green proof:** `./scripts/check.sh` ends `check: OK`. The guide
  states the sentinel convention, the boundary rules, the story
  requirement, the branch-picked order from 06-4b (committed:
  check before any write. Ignored: compose before any consumer,
  including standalone exports and the visual script), the
  scratch directory rule for source-mapped exports, and the
  opt-in fallback serving rule for direct loads with no exported
  HTML file. It records the
  06-9 spike result or blocker in the D-06 evidence entry.

## Order

Merge order, not development order. Stacked branches may be written
earlier. A unit merges only when its listed predecessors have
merged.

1. 06-1 first.
2. 06-5 after 06-1, before 06-2a. Boundary lint is the first gate:
   its ESLint blocks and rule tests land on the main branch before
   any widget package exists, and the existing lint and check
   steps then run them in CI for every later widget PR.
3. 06-2a, then 06-2b after 06-2a merges (glob and lockfile base).
   06-3 can run beside them. It needs only the 06-1 validators. Its
   mismatch test fails compose on slug or locale disagreement.
4. 06-4a after 06-2a, 06-2b, and 06-3. It lands the generator with
   no app import.
5. 06-7 after the 06-4a output format. It merges before 06-4b. Its
   real export proof runs on the stacked 06-4b branch.
6. 06-4b app wiring only after 06-4a, 06-5, and 06-7 have merged.
   No app file imports generated output before the boundary lint
   and the assertion script are on the main branch. This unit
   lands the per-profile CI exclusion steps in the same PR, with
   its workflow contract test committed red first, so the first
   generated destination builds are gated in CI from this PR on.
7. 06-6 after 06-4b. 06-6b after 06-6. It is in scope.
8. 06-8 after 06-4b, 06-5, 06-6, 06-7, and 06-6b. It retains the
   06-4b per-profile steps and adds Chromium provisioning, the
   rendered 404 invocations, the switcher invocation, and
   DEMO-06-1. It is last of the code units.
9. 06-9 is recorded as blocked and runs later. It does not block
   the gate. 06-10 after 06-8 and after the 06-9 blocked record.

06-4b touches `.github/workflows/` for the per-profile exclusion
steps in both branches (and, only in its git-ignored branch, for
the compose-before-export steps in the a11y and e2e jobs, plus
`scripts/visual.sh`). Unit 06-8 touches the same workflow file
for its Chromium and Playwright steps. No other code unit needs a
workflow edit to activate its gate: 06-5 runs in the existing
lint and check steps. Dependency commits sit in
06-1 (zod in `packages/widget-sdk`), 06-2a (workspace glob,
lockfile), 06-2b (lockfile for its three packages), and 06-4b (app
widget dependencies, lockfile). Unit 06-5b is dropped. Each future
dependency commit is eligible under D-25(b), settled in its
implementation PR when its license, maintenance and `pnpm audit`
checks pass.

## Tests that prove each exit criterion

| Exit criterion (`planning/src/phases/phase-06.md:212-222`) | Unit | Proof |
| --- | --- | --- |
| Compose and `compose --check` pass for all three profiles | 06-4a, 06-4b, 06-8 | CI steps in the branch order from 06-4b, quoted output. Committed: the pre-write default check first is the drift proof, kept separate. Both branches: a post-compose `compose --check` per profile in 06-4b (retained in 06-8), quoted per profile. A post-write check is never counted as drift proof |
| Web export succeeds for both destination profiles and flagship | 06-4b, 06-8 | Three scratch export steps in 06-4b (retained in 06-8). Assertion report and per-profile manifest JSON uploaded on every run for files produced, export logs only on failure |
| Excluded sentinels, package paths and route HTML absent | 06-7, 06-4b | Assertion report per profile, uploaded on every run for files produced with that profile's manifest JSON, against independent pinned sets. Includes the Cotijuba to Serra transition export in CI, with no manual cleanup between profiles, from 06-4b on |
| Excluded route deep link renders the branded 404 | 06-8 | Opt-in server fallback red test, then Playwright spec loading the original URL directly in dedicated scratch invocations, one per destination export, in the workspace job with its Chromium steps. File checks alone do not count |
| Flagship registry is exactly the union | 06-3, 06-4a | Union test, registry golden test with literal expected sets |
| Flagship destination switcher works in preview | 06-6b | Unit tests for selection, theme, `localStorage` persistence and `?d=<slug>` precedence. Playwright smoke with a direct reload at the post-switch URL, served as that unit specifies. Not claimed by 06-6 |
| Runtime flags cannot surface an excluded widget | 06-6, 06-8 | Hostile fixture unit test in 06-6, run in CI. Screenshot collected from the Serra scratch export as gate evidence in 06-8 |
| Boundary lint fails on widget-to-widget and app imports | 06-5 | Rule tests, quoted red runs. Lands before 06-2a, so CI gates widget packages from their first PR |
| Deliberate excluded import turns the fast gate red | 06-8 | DEMO-06-1 CI run A on a throwaway pull request (workspace job, check step, no check suppressed), then a green rerun on the unmodified head after the throwaway pull request is closed and its scratch branch deleted. Assertion failure proved without suppression by the local direct run (lint rule intact) and the committed 06-7 tests in CI. Every run quoted by identifier. Local and contract runs are supporting only |
| Compose fails on a string missing any of six locales | 06-4a | Generator test naming widget, key, locale, using each widget's own `locales/*.json` merged into generated catalogs under `apps/app/src/generated/`, never the hand-authored catalogs; the 06-2a `i18n:check` extension fails the same missing key |
| S5 spike recorded as blocked against D-06 | 06-9 | `docs/spikes/S5-native-exclusion.md` stating the blocker and what unblocks it |
| Authoring doc and policy note merged; D-06 evidence updated | 06-10 | `docs/widget-authoring.md`, register entry recording the blocked 06-9 spike |
| Human sign-off on side-by-side previews | Owner. 06-8 only collects previews | Owner sign-off itself. Blocked until the owner records it. Not an automated test. No unit claims it |

Local commands: `pnpm compose --profile <id>`, `pnpm compose --check`,
`pnpm lint:bounds`, `pnpm test`, `pnpm typecheck`, `pnpm i18n:check`,
`node tools/assert-exclusion.mjs --profile <id> --dist <scratch-dir>`
(the scratch directory is outside `apps/app/dist`), and
`./scripts/check.sh` before reporting any unit done.

## Risks

| Risk | Mitigation |
| --- | --- |
| Generator output drifts or is non-deterministic | Branch order in 06-4b and 06-8 (committed: `compose --check` before any write. Ignored: no drift claim, compose first), checksum in output, golden registry tests (06-4a) |
| Clean clone cannot build without compose (git-ignored registry) | Compose-first step in `pnpm check` in 06-4b. In that branch, compose steps before existing CI export jobs and inside `scripts/visual.sh` in the same PR. Per-profile CI steps in 06-4b |
| One generated directory for three profiles | Transition test in 06-4a. Per-profile branch sequence in 06-4b, cotijuba then serra with no manual cleanup, repeated in CI from that PR on |
| SDK upgrade changes autolinking or export behaviour (S5, S10) | Exclusion never relies on tree shaking; spike re-run joins the SDK upgrade checklist (06-9) |
| Sentinel dropped by the bundler | Static imports through registry and stubs; real transition exports in 06-7 |
| Compose updates its manifest to hide an excluded widget | Expected sets from authored inputs, pinned to literal sets in tests (06-7) |
| Source-mapped export lands in `apps/app/dist` and fails the bundle scan | Scratch directories outside `apps/app/dist` for every evidence export. `export:web` unchanged. Workflow contract test pins it (06-4b, extended in 06-8) |
| Placeholder widgets grow real features early | Review rejects business logic and network calls in `packages/widgets/` until Phase 08 |
| Route stub removal breaks stale deep links | Opt-in fallback serving in 06-8 plus the rendered 404 Playwright spec loading the original URL directly, in dedicated scratch invocations (`apps/app/src/app/+not-found.tsx`). The plain server response is the red case |
| Native spike spends free-tier build quota | Human approval first (D-08); local resolve and prebuild only; record a blocker instead |
| CI workspace job outgrows its 15 minute timeout | Measure the per-profile steps in 06-4b, then the full run in 06-8 including the Chromium install; split job with the same provisioning and a Fast gate entry only on that measured overrun in 06-8 |

Riskiest step: 06-4b. A mistake there costs a regenerated file,
which is the point of doing this phase on placeholders. A mistake
in the branch order instead breaks every clean clone (a write
before the committed check hides drift, and a missing compose
first leaves a clean ignored tree with no registry), so each
06-4b branch red case runs the real `pnpm check` path in a clean
tree for that branch, not only in-memory inputs. 06-4a carries
the generator risk before any app import exists.

## Rejected options

- Metro custom resolver as the exclusion mechanism. Fragile across
  SDK upgrades. Last resort, needs a decision note
  (`planning/src/phases/phase-06.md:139`).
- Separate repositories per destination. Multiplies pipelines with
  no proven need (phase page, Acceptable alternatives).
- Runtime flags as the only gate. The legacy app proved it
  insufficient (`planning/src/phases/phase-06.md:27,139`).
- Hand-maintained per-destination route groups. Non-deterministic,
  drifts, and cannot support negative assertions.
- Tree shaking, `__DEV__` folding or `EXPO_PUBLIC_*` guards as the
  primary mechanism (`planning/src/phases/phase-06.md:132`).
- Wildcard re-exports and dynamic widget imports outside the
  generated registry (`planning/src/phases/phase-06.md:130`).
- Presenting runtime hiding as exclusion in any doc, PR or gate
  claim (`planning/src/phases/phase-06.md:133`).
