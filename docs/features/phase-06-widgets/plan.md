# Plan: Phase 06 widget contract, compiler and two destination builds

Spec: [spec.md](spec.md). PR units follow the phase task table
(`planning/src/phases/phase-06.md:69-80`). Each unit commits its
failing test first and quotes the red and green runs (D-15). Each PR
targets about 400 changed lines. Generated output and lockfile
changes go in separate commits. Code units are hard PRs. The one
workflow unit (06-8) and every dependency change follow `AGENTS.md`
and D-24, including its stop list. File paths below name what exists
today. Files marked (new) do not exist yet.

## PR units

### 06-1 Widget contract SDK (depends on Phase 03)

- **Files:** `packages/widget-sdk/src/index.ts` (exists, currently
  `export {}`), `packages/widget-sdk/package.json` (exists, gains the
  same `zod` range as `packages/core/package.json`),
  `packages/widget-sdk/src/definition.ts` (new),
  `packages/widget-sdk/src/destination.ts` (new),
  `packages/widget-sdk/src/definition.test.ts` (new),
  `packages/widget-sdk/src/destination.test.ts` (new).
- **Red test first:** schema tests fail on an empty stub: an unknown
  capability, a bad `id`, a missing `routes` field and a destination
  with an unknown widget id each pass nothing and name no field.
  A type test pins literal `id` inference through `defineWidget`.
- **Green proof:** `pnpm --filter @guia-la/widget-sdk typecheck` and
  `pnpm test`. The destination validator is a pure function over
  plain objects, so 06-3 tests it here without importing root files.
- **Risk:** `packages/widget-sdk/tsconfig.json` includes only `src`.
  Root-level destination and profile files (06-3) sit outside every
  package tsconfig, so `pnpm typecheck` (`pnpm -r typecheck` in root
  `package.json`) will not reach them. See spec Contradictions.
- **Governance:** dependency commit (zod pin plus lockfile) is a
  D-24 stop-list change. It needs the owner, separate from code.

### 06-2 Six placeholder widget packages (depends on 06-1)

- **Files (new, per widget):** `packages/widgets/places/`,
  `packages/widgets/transport/`, `packages/widgets/tides/`,
  `packages/widgets/local-services/`, `packages/widgets/trails/`,
  `packages/widgets/guides/`, each with `package.json`,
  `tsconfig.json`, `src/index.ts`, `src/screen.tsx`,
  `src/screen.test.tsx` and `src/<widget>.stories.tsx`. Each
  `package.json` depends on `@guia-la/widget-sdk` and `@guia-la/ui`
  (`workspace:*`), following `packages/fixtures/package.json`.
- **Files (exist, edit):** `pnpm-workspace.yaml` (adds
  `packages/widgets/*`; `packages/*` does not match nested widget
  packages), `pnpm-lock.yaml` (from install, separate commit),
  `apps/storybook/.storybook/main.ts` and
  `apps/app/.rnstorybook/main.ts` (story globs gain
  `packages/widgets/*/src/*.stories.tsx`; both today match only
  `packages/ui/src/**/*.stories.tsx`),
  `apps/app/src/i18n/locales/en.json`,
  `apps/app/src/i18n/locales/pt-BR.json`,
  `apps/app/src/i18n/locales/es.json`,
  `apps/app/src/i18n/locales/fr.json`,
  `apps/app/src/i18n/locales/nl.json` and
  `apps/app/src/i18n/locales/de.json` (one `<widgetId>.*` key set per
  widget, if the owner picks app catalogs in intent.md).
- **Red test first:** one consumer test per widget imports the
  package by name, asserts the sentinel export and renders loading,
  empty, error and offline states through `packages/testing`
  (`renderWithTheme`). It fails before the packages exist. A second
  test asserts every declared widget key exists in all six catalogs.
- **Green proof:** `pnpm test`, `pnpm i18n:check`,
  `pnpm storybook:build`. Screens use `EmptyState`, `ErrorState`,
  `Skeleton` and `OfflineBanner` from `packages/ui/src/index.ts`.
- **Risk:** Six packages in one PR will pass 400 lines. Split as
  06-2a (`places`, `transport`, `tides`) and 06-2b
  (`local-services`, `trails`, `guides`) if the diff grows, with the
  same per-widget tests. The existing Places journey at
  `apps/app/src/app/[locale]/places/` uses fixture data through
  `apps/app/src/data/destination.ts`. The placeholder `places`
  screen must not silently replace it. See intent.md.
- **Governance:** workspace glob plus lockfile is a D-24 stop-list
  change. Package names need the owner (intent.md).

### 06-3 Destination manifests and build profiles (depends on 06-1)

- **Files (new):** `destinations/cotijuba/destination.ts`,
  `destinations/serra/destination.ts`, `profiles/cotijuba-web.ts`,
  `profiles/serra-web.ts`, `profiles/flagship.ts`. Each is thin data
  through `defineDestination` and the profile helper from 06-1.
- **Files (exist, read and cross-check):**
  `packages/fixtures/cotijuba/destination.json` and
  `packages/fixtures/serra/destination.json`,
  `packages/core/src/domain.ts` (`destinationSchema`, `UI_LOCALES`),
  `apps/app/src/config/env.ts` (`appVariantSchema`,
  `destinationForVariant`).
- **Red test first:** validator tests from 06-1 gain cases: unknown
  widget id, duplicate route pattern, undeclared capability and a
  destination whose id disagrees with its fixture file. Each fails
  naming the file and value.
- **Green proof:** validator tests plus a union test. The flagship
  set equals the computed union of the two destination sets. Profile
  ids equal the `APP_VARIANT` values in
  `apps/app/src/config/env.ts`.
- **Risk:** Two sources of destination truth (new manifests and the
  fixture JSON plus core schema). The cross-check test only helps if
  the owner states which source wins (intent.md). Do not let
  `destinationForVariant` and the profile files drift silently.

### 06-4 Generator `tools/compose` (depends on 06-3)

- **Files (new):** `tools/compose/compose.mjs`,
  `tools/compose/compose.test.ts`, outputs under
  `apps/app/src/generated/` (registry, per-profile manifest JSON,
  composed config fragment) and route stubs under the app router
  tree (path per intent.md).
- **Files (exist, edit):** root `package.json` (scripts `compose`
  and `compose:check`; the `check` chain gains the compose step the
  app import needs, see Risk), `apps/app/package.json` (six widget
  workspace dependencies, following the existing `@guia-la/*` deps),
  `apps/app/app.config.ts` (consumes the composed fragment, per
  intent.md), `.gitignore` (generated output, if git-ignored),
  `apps/app/src/app/index.tsx` (home lists included widget cards
  from the registry, filtered by 06-6 flags, below the existing
  locale picker).
- **Red test first:** generator unit tests over plain-object inputs:
  unknown widget id fails naming id and file; a missing widget
  package fails naming the package; a duplicate route pattern
  fails; a widget string missing one locale fails naming widget,
  key and locale; the serra-web registry text contains no `tides`
  import; the flagship registry contains all six imports; the
  checksum changes when an input version changes; `--check` fails
  after a hand edit to generated output. One integration test runs
  the real manifests into a temporary directory.
- **Green proof:** `pnpm compose --profile serra-web`,
  `pnpm compose --check`, `pnpm test`, `pnpm typecheck` with the
  cotijuba-web output in place.
- **Loading TS inputs:** manifests and widget manifests are TypeScript.
  A plain `.mjs` tool cannot import them without a loader. The first
  candidate reuses the repo precedent in
  `tools/d1-parity/ts-resolve.mjs` through `node --import` in the
  root script. The fallback is running the generator under Vitest,
  as `pnpm api:generate` does for `packages/contracts`. The red
  integration test pins whichever mechanism is chosen. No new loader
  dependency without the owner (D-24 stop list).
- **Risk, riskiest step of the phase:** A committed app file imports
  the generated registry. If generated output is git-ignored, a clean
  clone cannot typecheck or test until compose runs. The `check`
  chain and CI must compose before `tsc` and Vitest. One output
  directory also serves all three profiles, so CI must compose,
  check, export and assert one profile at a time (06-8). Composed
  config fragments also collide with the self-contained rule in
  `apps/app/app.config.ts` (spec Contradictions).

### 06-5 Boundary enforcement (depends on 06-2)

- **Files (exist, edit):** `eslint.config.js` (new blocks for
  `packages/widgets/**` and for app-to-widget imports, following the
  existing `packages/contracts` and `packages/api-client` blocks),
  root `package.json` (script `lint:bounds`). The existing
  `i18n/no-user-facing-literal` block in `eslint.config.js` gains
  `packages/widgets/src` `.tsx` files, with the same test and story
  exclusions it applies to `packages/ui`.
- **Files (new):** `tools/eslint-rules/widget-boundary.test.ts`,
  following `tools/eslint-rules/package-boundary.test.ts` (Linter API
  over fixture source strings, no scratch files in the tree).
- **Red test first:** fixture sources with a widget-to-widget import,
  a deep import into another widget, an app import of a widget
  outside `generated/`, a wildcard re-export and a dynamic
  `import()` of a widget. Each fails with file and line. Allowed
  imports from requirement 7 pass.
- **Green proof:** `pnpm lint:bounds` clean on the real tree,
  `pnpm lint` clean, rule tests green.
- **Risk:** `@guia-la/map` in the allowlist does not exist yet
  (spec Contradictions). The rule must not fail on a package that
  is absent, and must not quietly allow `@guia-la/fixtures` unless
  the owner amends the allowlist. Dependency-cruiser is a separate
  owner-gated step (06-5b): new dependency, new
  `.dependency-cruiser.json` (new), D-24 stop list. If the owner
  declines, record the deviation from
  `planning/src/phases/phase-06.md:75` in the PR.

### 06-6 Runtime flags client (depends on 06-4)

- **Files (new):** `apps/app/src/lib/widget-flags.ts`,
  `apps/app/src/lib/widget-flags.test.ts`,
  `apps/app/src/data/flag-fixture.ts`.
- **Files (exist, edit):** `apps/app/src/app/index.tsx` (applies
  flags to the card list from 06-4). The provider interface sits
  beside the existing fixture seam in `apps/app/src/data/`.
- **Red test first:** `applyWidgetFlags` over the generated registry
  shape: a flag hides an included widget; a flag reorders included
  widgets; `{"tides": true}` against the serra registry logs the
  unknown id once and returns the registry unchanged; an unknown id
  never throws.
- **Green proof:** `pnpm test`. The hostile-fixture screenshot is
  gate evidence in 06-8, not a unit test.
- **Risk:** Scope creep into a real API client. The fixture provider
  returns plain data. Phase 07 already ships `packages/api-client`
  (`packages/api-client/src/client.ts`) in this tree, but no flag
  endpoint exists in `packages/contracts`. Whether 06-6 defines
  that contract now is an owner question (intent.md). Default here:
  fixture provider only, endpoint handed to Phase 07.

### 06-7 Exclusion assertions (depends on 06-4)

- **Files (new):** `tools/assert-exclusion.mjs`,
  `tools/assert-exclusion.test.ts`.
- **Files (exist, precedent only):**
  `tools/bundle-scan/bundle-scan.mjs` (walk, text sniffing, exit
  codes 0, 1 and 2, findings name file and rule, never content).
- **Red test first:** tests build tiny temporary export trees:
  an excluded sentinel in a JS chunk fails; an excluded sentinel in
  a source map fails; an excluded package path in map `sources`
  fails; a missing included sentinel fails; HTML under an excluded
  route prefix fails for one locale; a missing included locale page
  fails; an empty directory fails as exit 2, never a pass.
- **Green proof:** `pnpm test` for the tools project, plus one manual
  run against a real cotijuba-web export in the 06-7 PR body.
- **Risk:** Sentinel strings must survive into source maps. If Metro
  drops an unused sentinel export, the included-present check fails
  on a correct build. The registry and route stubs must reference
  each widget, which requirement 5 already forces through static
  imports. The test pins this on a real export, not only on fixtures.

### 06-8 CI wiring and DEMO-06-1 (depends on 06-7)

- **Files (exist, edit):** `.github/workflows/ci.yml` (workspace job
  in `planning/src/phases/phase-06.md:78`), root `package.json`
  (scripts `export:web:flagship`, and per-profile output in the
  assertion steps).
- **Keep:** `pnpm export:web` keeps writing `apps/app/dist`.
  `scripts/s1-assert.sh`, `pnpm credentials:check` and
  `pnpm a11y:app` read that directory today. Serra and flagship
  exports go to their own output directories for the assertion step
  only, so the S1 and credential gates keep their current inputs.
  Adding `-s external` to `export:web` is safe for those readers and
  required for the cotijuba assertion.
- **Steps per profile, in order:** compose, `compose --check`,
  export with external source maps to a clean directory, assert,
  upload the report on failure. One profile at a time, because all
  profiles share one generated directory (06-4).
- **DEMO-06-1, the deliberate-failure demonstration:** On a scratch
  branch, add `import "@guia-la/widgets-tides"` to the Serra app
  shell (`apps/app/src/app/_layout.tsx`). Run `pnpm lint:bounds`.
  It must fail naming that import (spec requirement 7). Then, on the
  scratch branch only, bypass lint locally, compose `serra-web`,
  export and run the assertion script. It must fail naming the
  tides sentinel or package path. Revert the scratch branch. Re-run
  lint, compose, export and assertions green. Quote the failing step
  names and exit codes, plus the green runs, in the PR evidence
  (`planning/src/phases/phase-06.md:203,218`). The demo branch never
  merges.
- **Red test first:** the CI step itself is the test. Before the
  workflow edit, DEMO-06-1 run locally shows lint red. The workflow
  PR then proves the same import turns the CI job red at the lint
  step, and the forced-past-lint run proves the assertion step red.
- **Risk:** The workspace job timeout is 15 minutes
  (`.github/workflows/ci.yml`). Three composes and three web exports
  may not fit. Measure the first run. Splitting into a separate job
  still needs a Fast gate `needs` entry, in this same workflow PR.
- **Governance:** `.github/workflows/` is a governance file.
  Recorded owner approval before merge, or the D-24 conditions with
  two senior `VERDICT: MERGE` verdicts at the exact head.

### 06-9 Native one-module spike S5 (depends on 06-4, optional)

- **Files (new):** `docs/spikes/S5-native-exclusion.md`.
- **Files (exist, scratch branch only):** `apps/app/package.json`
  (generated `expo.autolinking.exclude` for one module). Prebuild
  output folders are not committed.
- **Red test first:** Before the change, `npx
  expo-modules-autolinking resolve` output contains the spiked
  module. That recorded output is the failing baseline the spike
  must flip.
- **Green proof:** After the generated exclusion, the resolve output
  no longer contains the module. Diffs of `settings.gradle`,
  `Podfile.lock` and `AndroidManifest.xml` (or their absence) are
  quoted in the spike note. No general mechanism, no shipped config.
- **Risk:** No placeholder widget has a real native dependency. The
  spike branch declares one existing Expo package already in
  `apps/app/package.json` as the spiked widget dependency, on the
  scratch branch only. Local resolve and prebuild need no cloud
  build. Any EAS build needs owner approval first (D-08, free tier
  quota). If blocked, the note says so and names the input needed.
  The gate accepts a recorded blocker
  (`planning/src/phases/phase-06.md:220`).

### 06-10 Documentation and evidence (depends on 06-8)

- **Files (new):** `docs/widget-authoring.md`.
- **Files (exist, edit):** `planning/decisions.md` (D-06 evidence
  entry only, status unchanged), `docs/human-todo.md` (only if the
  spike lands as blocked).
- **Red test first:** No behaviour test. The red step is running the
  guide commands as written before they are documented: compose each
  profile from a clean state, then export and assert. Undocumented
  steps taken during the run become guide steps.
- **Green proof:** `./scripts/check.sh` ends `check: OK`. The guide
  states the sentinel convention, the boundary rules, the story
  requirement and the compose-before-check order from 06-4.

## Order

06-1 first. Then 06-2 and 06-3 in parallel (06-3 needs only the
06-1 validators). Then 06-4. 06-5 can run beside 06-4 once 06-2
lands. 06-6 and 06-7 depend on 06-4 and can run in parallel. 06-8
last of the code units. 06-9 can run any time after 06-4 and does not
block the gate if recorded as blocked. 06-10 after 06-8.

Only 06-8 touches `.github/workflows/`. Dependency commits sit in
06-1 (zod in `packages/widget-sdk`), 06-2 (workspace glob, six
widget packages, lockfile) and the optional 06-5b. Each is a D-24
stop-list change and needs the owner at that point, not at phase
start.

## Tests that prove each exit criterion

| Exit criterion (`planning/src/phases/phase-06.md:212-222`) | Unit | Proof |
| --- | --- | --- |
| Compose and `compose --check` pass for all three profiles | 06-4, 06-8 | CI steps, quoted output |
| Web export succeeds for both destination profiles and flagship | 06-8 | Three export steps, logs uploaded |
| Excluded sentinels, package paths and route HTML absent | 06-7, 06-8 | Assertion report artifact per profile |
| Flagship registry is exactly the union; switcher works | 06-3, 06-4, 06-6 | Union test, registry golden test, preview screenshots |
| Runtime flags cannot surface an excluded widget | 06-6 | Hostile fixture unit test plus screenshot |
| Boundary lint fails on widget-to-widget and app imports | 06-5 | Rule tests, quoted red runs |
| Deliberate excluded import turns the fast gate red | 06-8 | DEMO-06-1 red and green evidence |
| Compose fails on a string missing any of six locales | 06-4 | Generator test naming widget, key, locale |
| S5 spike evidence recorded against D-06, or blocked | 06-9 | `docs/spikes/S5-native-exclusion.md` |
| Authoring doc and policy note merged; D-06 evidence updated | 06-10 | `docs/widget-authoring.md`, register entry |
| Human sign-off on side-by-side previews | 06-8 | PR evidence; owner action, not a test |

Local commands: `pnpm compose --profile <id>`, `pnpm compose --check`,
`pnpm lint:bounds`, `pnpm test`, `pnpm typecheck`, `pnpm i18n:check`,
`node tools/assert-exclusion.mjs --profile <id> --dist <dir>`, and
`./scripts/check.sh` before reporting any unit done.

## Risks

| Risk | Mitigation |
| --- | --- |
| Generator output drifts or is non-deterministic | `compose --check` in CI, checksum in output, golden registry tests (06-4) |
| Clean clone cannot build without compose (git-ignored registry) | Compose step before typecheck and tests in `pnpm check` and CI (06-4, 06-8) |
| One generated directory for three profiles | Per-profile compose, check, export, assert sequence (06-8) |
| SDK upgrade changes autolinking or export behaviour (S5, S10) | Exclusion never relies on tree shaking; spike re-run joins the SDK upgrade checklist (06-9) |
| Sentinel dropped by the bundler | Static imports through registry and stubs; real-export test in 06-7 |
| Placeholder widgets grow real features early | Review rejects business logic and network calls in `packages/widgets/` until Phase 08 |
| Route stub removal breaks stale deep links | Branded 404 journey in the gate (`apps/app/src/app/+not-found.tsx`) |
| Native spike spends free-tier build quota | Human approval first (D-08); local resolve and prebuild only; record a blocker instead |
| CI workspace job outgrows its 15 minute timeout | Measure in 06-8; split job with a Fast gate entry if needed |

Riskiest step: 06-4. A mistake there costs a regenerated file, which
is the point of doing this phase on placeholders. A mistake in the
compose-before-check order instead breaks every clean clone, so the
integration test runs the real manifests and the real `pnpm check`
path, not only in-memory inputs.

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
