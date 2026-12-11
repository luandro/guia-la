# Spec: Phase 06 widget contract, compiler and two destination builds

- **Intent:** [intent.md](intent.md)
- **Scope:** PR units 06-1 to 06-10 from
  `planning/src/phases/phase-06.md:69-80`. Each requirement below is
  observable by a test or a command. Proposed paths may change with
  the implementation, except where the phase page or an approved
  decision fixes them.

## Requirements

1. **Widget contract SDK (06-1).** `packages/widget-sdk` exports a
   zod-validated `WidgetManifest` and `WidgetManifest` type, plus
   `defineWidget` and `defineDestination` helpers with literal-type
   inference for `id` (`planning/src/phases/phase-06.md:71,90-103`).
   The manifest carries `id`, `version`, `capabilities`, `nativeDeps`,
   `configSchema`, `routes` (pattern and title key) and `cards`. The
   `id` matches `^[a-z][a-z0-9-]*$`. The closed widget id set is
   `places`, `transport`, `tides`, `local-services`, `trails`,
   `guides` (`docs/glossary.md`). Capability values come from the
   closed set `location`, `maps`, `offlineMaps`, `camera`, subject to
   the open question in intent.md. Type tests pin that a misspelled
   `id` or an unknown capability fails `tsc`. Schema tests pin that
   an invalid manifest fails with the field named.
2. **Placeholder widgets (06-2).** Six packages exist under
   `packages/widgets/` (new): `places`, `transport`, `tides`,
   `local-services`, `trails`, `guides`. Each package has one screen,
   four states (loading, empty, error, offline), one Storybook story,
   and one sentinel export of the form
   `export const __GUIA_WIDGET_<ID>__ = true`
   (`planning/src/phases/phase-06.md:72,120-122`). Placeholder screens
   make no network call and hold no business logic. Each screen
   renders through `@guia-la/ui` primitives only. A test per widget
   asserts the four states and the sentinel value. Stories join the
   existing Storybook globs in `apps/storybook/.storybook/main.ts`
   and `apps/app/.rnstorybook/main.ts`, which today match only
   `packages/ui/src/**/*.stories.tsx`.
3. **Destination manifests (06-3).** Cotijuba includes `places`,
   `transport`, `tides`, `local-services`. Serra includes `places`,
   `trails`, `guides`. Serra data is synthetic fixture data only
   (`planning/src/phases/phase-06.md:73`;
   `SPEC.md` section 7). Validation fails fast, naming the file and
   the value, on an unknown widget id, a duplicate route pattern or
   an undeclared capability. A manifest that names a widget package
   missing from the workspace fails compose with the package name.
4. **Build profiles (06-3).** Three profiles exist:
   `cotijuba-web`, `serra-web` and `flagship`. A web profile serves
   one destination. Its widget set is that destination set. The
   flagship widget set is the union of both destination sets, all six
   ids (`planning/src/phases/phase-06.md:48,124`). A test pins the
   union arithmetic from the two manifests, not from a hand-written
   flagship list. Profile ids match the existing `APP_VARIANT`
   values in `apps/app/src/config/env.ts`.
5. **Generator (06-4).** `tools/compose` (new) runs as
   `pnpm compose --profile <id>` for each profile and emits, into
   `apps/app/src/generated/` (new, generated):
   - `registry.ts` with explicit static imports of selected widgets
     only, exported as one `as const` record keyed by widget id. No
     wildcard re-export. No dynamic `require` or `import()`.
   - Route stubs for included widgets only, under the app router
     tree. Excluded widgets get no stub. The exact stub path is the
     open question in intent.md; the observable rule is that Expo
     Router discovers a route only when the widget is included.
   - Composed `app.config.ts` fragments: permissions and config
     plugins derived from selected widgets, from their declared
     `capabilities` and `nativeDeps` only. An undeclared permission
     or plugin fails compose.
   - One human-readable manifest JSON per profile, listing profile,
     destinations, included widgets with versions, excluded widgets,
     capabilities, native dependencies and routes.
   - An input checksum, computed from the manifest and profile
     inputs, stamped into the registry output and the manifest JSON.
   `pnpm compose --check` regenerates to a temporary location and
   exits non-zero, naming the first differing file, when regeneration
   differs from the output on disk. Nothing outside the generator
   writes to `apps/app/src/generated/` or the route stub directory
   (`planning/src/phases/phase-06.md:86,124`).
6. **Widget strings and locales (06-1, 06-4).** Every user-facing
   string in a placeholder widget is an i18n key. No widget screen
   hardcodes a user-facing literal (D-14). Compose fails, naming the
   widget, the key and the missing locale, when a declared widget
   string lacks a translation in any of `en`, `pt-BR`, `es`, `fr`,
   `nl`, `de`. The six app catalogs in `apps/app/src/i18n/locales/`
   and the check in `tools/i18n-check/i18n-check.mjs` are the
   existing completeness mechanism. Where widget translations live
   is an open question in intent.md. The fail-fast rule here covers
   UI strings. Content fallback semantics in `SPEC.md` section 10a
   are not changed by this phase.
7. **Boundary enforcement (06-5).** Widget-to-widget imports fail
   lint, including deep imports into another widget package.
   App-to-widget imports fail lint outside
   `apps/app/src/generated/` and the generated route stubs. A widget
   may import only `@guia-la/widget-sdk`, `@guia-la/ui`,
   `@guia-la/core`, `@guia-la/map`, `@guia-la/api-client` and
   `@guia-la/contracts`
   (`planning/src/phases/phase-06.md:75`). Wildcard re-exports of a
   widget package fail the same lint. The base mechanism is ESLint
   `no-restricted-imports` in `eslint.config.js`, following the
   existing blocks for `packages/contracts` and `packages/api-client`.
   Whether dependency-cruiser also runs is an owner decision (see
   intent.md). Red tests plant one widget-to-widget import and one
   app import outside `generated/`; each fails with file and line.
8. **Runtime flags (06-6).** The app fetches a per-destination flag
   set through a provider interface, with a fixture provider until
   Phase 07 serves flags (`planning/src/phases/phase-06.md:76`). The
   generated registry is the closed set. A flag for an excluded or
   unknown widget id is logged and ignored. A flag can only hide or
   reorder widgets already in the registry. A hostile fixture such as
   `{"tides": true}` served to the serra-web build renders no tides
   widget and logs the unknown id. This is tested in a unit test and
   shown in the gate PR.
9. **Exclusion assertions (06-7).** `tools/assert-exclusion.mjs`
   (new) runs per profile against a clean export for that profile and
   emits a markdown report artifact. It reads the profile manifest
   JSON from requirement 5 as its expected set, so the expected list
   is not written twice. For each profile it asserts:
   - **Bundle:** zero occurrences of each excluded widget sentinel
     and zero occurrences of each excluded package path in the
     exported JS chunks and in the external source maps. Each
     included sentinel occurs at least once in the source maps.
   - **Routes:** no exported HTML file exists under an excluded
     widget route prefix, for any of the six locale prefixes.
     Exported HTML exists under each included widget route prefix,
     for each locale. A deep link to an excluded route renders the
     branded 404 from `apps/app/src/app/+not-found.tsx`.
   - **Native config:** the composed flagship fragment lists only
     permissions and plugins implied by selected widgets, and the
     per-profile manifest JSON lists the same set. Destination web
     profiles claim no native exclusion. That scope is D-06.
   The script exits non-zero and names the profile, widget and file
   on the first failed assertion class, and writes the report either
   way. A missing export directory or an empty bundle is a failure,
   never a pass, following `tools/bundle-scan/bundle-scan.mjs`.
   Tree shaking is never the mechanism. Exclusion comes from not
   importing (`planning/src/phases/phase-06.md:126`).
10. **Native exclusion spike (06-9).** One widget with one native
    dependency is the whole spike. The generator writes
    `expo.autolinking.exclude` for that one module into a generated
    `package.json`. Evidence is a before and after diff of
    `npx expo-modules-autolinking resolve` output and of prebuild
    files (`settings.gradle`, `Podfile.lock`, `AndroidManifest.xml`),
    recorded in the PR or in `docs/spikes/S5-native-exclusion.md`
    (new), plus an evidence entry against D-06. No general native
    exclusion mechanism lands. No cloud build runs without owner
    approval under D-08. If the spike does not run, the record states
    the blocker and what unblocks it.
11. **CI wiring (06-8).** The fast gate composes all three profiles,
   runs `compose --check`, exports each web profile to its own clean
   output directory with external source maps, and runs the exclusion
   assertions per profile. The report and export logs upload as
   artifacts on failure. The deliberately broken build from plan.md
   (DEMO-06-1) turns this gate red, then green after revert, with
   both runs quoted (`planning/src/phases/phase-06.md:218`).
12. **Documentation (06-10).** `docs/widget-authoring.md` (new) covers
   the contract, boundaries, stories, the sentinel convention, and
   how to opt a widget into a destination. A flagship-versus-dedicated
   build policy note in the same file references D-06 and D-07 by id
   and status. The D-06 evidence entry in `planning/decisions.md`
   records the spike result or the blocker. No decision status
   changes in this phase.

## Design

### Widget contract

One manifest per widget package, validated by the schema in
requirement 1 at import time in tests and at compose time in the
generator. `defineWidget` infers literal types for `id` and for the
config type, so a destination manifest that names an unknown id
fails `tsc` where the id is a literal union member, and fails
compose where it is not. The sentinel export is part of the
convention, checked in review and by requirement 9. It is not a
type-level member of the manifest.

### Manifests and profiles

Destination manifests name a widget allowlist and per-widget config.
Per-widget config is validated against the widget `configSchema` at
compose time. A profile names the destinations it serves. The
shipped widget set of a build is the union of its destinations'
allowlists, so the flagship list is computed, never maintained by
hand. This matches `SPEC.md` section 7.

| Profile | Destinations | Included widgets | Excluded widgets |
| --- | --- | --- | --- |
| `cotijuba-web` | cotijuba | places, transport, tides, local-services | trails, guides |
| `serra-web` | serra | places, trails, guides | transport, tides, local-services |
| `flagship` | cotijuba, serra | all six ids | none |

### Generator

Inputs: the six widget manifests (discovered through workspace
packages), two destination manifests and three profile definitions.
Outputs: requirement 5. The generator is deterministic. The same
inputs produce byte-identical output, and the checksum records which
inputs produced a given output. Failure modes are named errors, not
partial output: unknown widget id, missing widget package, duplicate
route pattern, undeclared capability, missing locale string.

### Exclusion assertions

The assertion script is a negative test. It proves absence, not
presence. Presence checks (included sentinel, included route HTML)
guard against a vacuous pass on an empty or wrong export. Each
profile export goes to its own clean directory, because the current
root scripts `export:web` and `export:web:serra` both write
`apps/app/dist`. The Atlas file from `EXPO_ATLAS=true` inlines env
values and is a secret artifact. It is never uploaded
(`planning/src/phases/phase-06.md:135,192`).

## Contradictions

Flagged for the owner. None of these is resolved by this spec.

- **Contract fields.** `SPEC.md` section 6 shows `stories` (required,
  including error and offline states) and `analyticsEvents` on
  `WidgetDefinition<C>`, with `configSchema: ZodSchema<C>` and no
  `camera` capability. The phase schema at
  `planning/src/phases/phase-06.md:94-101` has `nativeDeps` and
  `camera`, types `configSchema` as a plain record, and has neither
  `stories` nor `analyticsEvents`.
- **Route shape.** The phase page puts stubs under
  `apps/app/src/app/(widgets)/` (`planning/src/phases/phase-06.md:74`).
  D-14 and `SPEC.md` section 10a require locale-prefixed web routes,
  and the app today routes through `apps/app/src/app/[locale]/`.
  A `(widgets)` group at the top level carries no locale segment.
- **Destination and profile truth.** New `destination.ts` and profile
  files would duplicate the variant mapping in
  `apps/app/app.config.ts` (`flagship` to `cotijuba` today) and
  `apps/app/src/config/env.ts`, and the fixture destinations in
  `packages/fixtures/cotijuba/destination.json` and
  `packages/fixtures/serra/destination.json`, whose schema in
  `packages/core/src/domain.ts` allows only `cotijuba` and `serra`.
  The phase QA journeys also require a flagship destination switcher
  that the current single-destination `flagship` mapping cannot
  express.
- **Composed app config.** Requirement 5 composes fragments into app
  config. `apps/app/app.config.ts` states it is self-contained
  because the Expo config loader transpiles only that file, and
  `apps/app/src/config/app-config.test.ts` pins that behaviour
  through the real `expo config` command.
- **Two `places` screens.** Requirement 2 adds a placeholder `places`
  widget. The app already ships a fixture-backed Places journey in
  `apps/app/src/app/[locale]/places/index.tsx` and
  `apps/app/src/app/[locale]/places/[slug].tsx`. Both cannot own the
  same route pattern.
- **Missing `@guia-la/map`.** Requirement 7 allows widgets to import
  `@guia-la/map`. No such package exists in this repo. The map
  contract is Phase 08 work (`SPEC.md` section 8, D-05). The allowlist
  also omits `@guia-la/fixtures`, which the app data seam in
  `apps/app/src/data/destination.ts` uses today.
- **Phase 07 sequencing.** Task 6 (`planning/src/phases/phase-06.md:76`)
  assumes a fixture flag provider until Phase 07. Phase 07 code
  (`apps/api`, `packages/contracts`, `packages/api-client`) already
  exists in this tree, and no flag endpoint exists in
  `packages/contracts`. The handoff at
  `planning/src/phases/phase-06.md:253` to Phase 07 does not match
  the tree.
- **Export mechanics.** The phase assertions assume per-profile
  source-mapped exports (`planning/src/phases/phase-06.md:190-191`).
  The current root scripts export without `-s external` and share
  one output directory. `apps/app/app.config.ts` also records that
  SDK 58 enables async routes on web by default, so JS is split per
  route. The phase positive test that each included sentinel appears
  exactly once per export (`planning/src/phases/phase-06.md:197`)
  is therefore not a stable criterion. Requirement 9 asserts at
  least one occurrence in source maps instead.
- **Decision status.** The phase prerequisites treat the SDK 58
  stack and the flagship model as settled
  (`planning/src/phases/phase-06.md:18`). D-02 and D-07 are
  `proposed` in `planning/decisions.md`. Statuses are copied, not
  upgraded, here.
- **Workspace shape.** `pnpm-workspace.yaml` lists `packages/*`.
  Nested packages under `packages/widgets/` need a new glob. The
  phase illustration imports `@guia-la/widgets-places`
  (`planning/src/phases/phase-06.md:108`), which fixes a package
  naming scheme the task table does not state.
- **Generated output.** The phase page puts generator output in a
  git-ignored directory regenerated in CI
  (`planning/src/phases/phase-06.md:50`). `compose --check` then has
  no committed output to diff against, only output regenerated
  earlier in the same CI job. Other generated files in this repo,
  such as `packages/contracts/openapi.json`, are committed and
  snapshot-tested.
- **Typecheck reach.** Root-level `destination.ts` and profile files
  sit outside every package `tsconfig.json` in this repo. `pnpm
  typecheck` runs `pnpm -r typecheck` per package, so those files
  would not be typechecked unless they live in a package or gain one.

## Non-goals

- Real widget behaviour, business logic, network calls or real data.
  Phase 08 owns real verticals (`planning/src/phases/phase-06.md:82`).
- General per-destination native exclusion. D-06 de-scopes it to the
  one-module spike in requirement 10.
- A dynamic plugin loader, wildcard registry or runtime-only hiding
  presented as exclusion (`SPEC.md` section 3;
  `planning/src/phases/phase-06.md:130-133`).
- New destinations beyond Cotijuba and Serra. Store builds, deploys
  and cloud resources. Any paid tier (D-08).
