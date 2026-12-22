# Plan: Destination registry and profile-scoped fixtures

- **Files that change:**
  - `packages/core/src/{identity,destinations,fixture-loader}.ts`, core
    exports/tests, `domain.ts`, and `package.json` subpath exports.
  - `packages/fixtures/src/{loader,profile}.ts`, new per-destination profile
    modules, parser/loader exports and tests, and package subpath exports.
  - `apps/app/app.config.ts`, `src/config/env.ts`, `src/data/destination.ts`,
    `metro.config.js`, a tested fixture-profile resolver helper, and config
    tests.
  - `packages/ui/src/theme/presets.ts`, preset tests, the core workspace
    dependency, and its `pnpm-lock.yaml` importer entry.
  - `eslint.config.js` and the root `package.json` export script.
  - This feature's `intent.md`, `spec.md`, and `plan.md`.
- **Order of work:** (failing tests first — D-15)
  1. Commit these artifacts and tests for core-derived identity/loaders,
     isolated profiles, registry-derived UI presets, and Metro profile
     selection. Record the expected red run. Replaying `a126ef4` on
     2026-12-17 with the five new/changed suites produced
     `Test Files  5 failed (5)` and `Tests  no tests`; the errors named the
     missing `@guia-la/core/identity`, `./destinations.js`, and
     `./profiles/cotijuba.js` modules.
  2. Add core identity and bound fixture validation; derive domain and app
     schemas/variant behavior from it.
  3. Split fixture imports into profiles, switch app data to the profile
     specifier, and add the narrow Metro alias.
  4. Derive UI preset ids/registries and test data from core identity.
  5. Run targeted green tests, then workspace typecheck/test/lint/i18n checks.
     Export both web profiles and assert the other destination's fixture-id
     sentinel is absent. Use `expo export --clear` when switching variants in
     one local workspace: Metro otherwise reuses the previous variant's cached
     Expo config even though the fixture profile resolver has changed.
  6. Update this plan in the implementation commit if the file set or design
     diverges.
- **Tests that prove it:**
  - Core: registry ids/metadata, default and derived app variants, schema
    options, bound loader success and cross-destination identity rejection.
  - Fixtures: each profile loads only its own id; a recursive import-graph
    test proves every transitively imported JSON file belongs to that profile;
    the root profile table is exhaustive over core ids. Existing all-fixtures
    behavior remains green, including error results for unknown ids and
    object-prototype keys.
  - App: resolver maps flagship/Cotijuba/Serra to the right profile, delegates
    unrelated imports, and rejects invalid variants; existing real Expo
    config test remains green.
  - UI: preset keys and ids equal core registry ids, and tests iterate the
    registry rather than a separately maintained preset list.
  - Bundle evidence: dedicated exports contain their own `fx-<id>-` fixture
    sentinel and not the other destination's sentinel.
- **Risks and the riskiest step:** The riskiest step is Expo config/Metro
  resolution across Node, Vitest, web, and native. The identity-only package
  subpath limits Expo config imports; the existing real Expo config command
  catches loader regressions. Resolver tests plus real web exports catch
  accidental all-destination inclusion. Type widening from object/array
  derivation is guarded by package typechecks and literal registry types.
- **Rejected options:** Core importing concrete fixtures (dependency cycle
  and all-data bundling); dynamic fixture imports or runtime flags (not
  exclusion); relying on Metro tree shaking (explicitly not load-bearing in
  Phase 06); a full profile generator (Phase 06 scope); duplicating a JSON
  registry for Expo config (would create a second source of truth).
- **Implementation notes:** The registry preserves the existing Serra fixture
  name, `Serra Vidraça`. The package's `./profile` export maps directly to the
  Cotijuba profile for non-Metro consumers; `src/profile.ts` is the shared
  profile factory. Transitive static-import and production-seam assertions
  live in the app config suites, while a `no-restricted-imports` rule rejects
  the all-fixtures package throughout non-test app source. Profile subpaths
  use one wildcard export, and the Serra web export passes `--clear` to avoid
  cross-variant Metro cache reuse. `profiles.test.ts` covers runtime behavior.
  Cotijuba exported 53 HTML routes with 7 `fx-cotijuba-` ids and no
  `fx-serra-` id; Serra exported 41 HTML routes with 5 `fx-serra-` ids and no
  `fx-cotijuba-` id.

## Rebase onto main (594 commits, #113 follow-up)

After the PR opened, main introduced a branded `DestinationId` in
`packages/db` (guarded by `db-boundary/no-raw-db`) and added the required
`timeZone` field to `destinationSchema`. Resolutions:

- Core's identity union is now `DestinationKey` (and the registry is keyed by
  it), so the name `DestinationId` belongs only to the db tenant handle.
- `timeZone` joined the identity registry, and the registry test builds its raw
  destination from it, so identity metadata still has one source.
- Main's `SLUG_PATTERN` export was kept alongside the registry exports.

`pnpm check` after the rebase: 181 test files, 3149 tests passed.
