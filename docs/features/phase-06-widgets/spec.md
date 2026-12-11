# Spec: Phase 06 widget contract, compiler and two destination builds

- **Intent:** [intent.md](intent.md)
- **Scope:** PR units 06-1 to 06-10 from
  `planning/src/phases/phase-06.md:69-80`. Sub-units 06-2a/06-2b and
  06-4a/06-4b split their parent units. Unit 06-6b is conditional on
  an owner answer (requirement 8a). Each requirement below is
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
   the open question in intent.md. The field set is also conditional.
   If the owner requires `stories` and `analyticsEvents`, they become
   required fields, and the `configSchema` type follows that answer.
   Schema and type tests then pin those fields too. If the owner
   keeps the phase schema, the list above stands. This spec does not
   pick a branch. Type tests pin that a misspelled
   `id` or an unknown capability fails `tsc`. Schema tests pin that
   an invalid manifest fails with the field named.
2. **Placeholder widgets (06-2a, 06-2b).** Six packages exist under
   `packages/widgets/` (new): `places`, `transport`, `tides`,
   `local-services`, `trails`, `guides`. Package names follow the
   owner answer in intent.md. This spec pins ids and paths, not final
   package names. Each package has one screen,
   four states (loading, empty, error, offline), one Storybook story,
   and one sentinel export of the form
   `export const __GUIA_WIDGET_<ID>__ = true`
   (`planning/src/phases/phase-06.md:72,120-122`). Placeholder screens
   make no network call and hold no business logic. Each screen
   renders through `@guia-la/ui` primitives only. The `places` route
   is conditional (intent.md). If the owner picks replacing the
   existing journey, that journey is removed or rewired in 06-2a. If
   the owner picks sitting beside it, the widget uses a different
   route pattern. No route is shared either way. A test per widget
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
   Agreement with fixture destination files is conditional
   (intent.md). If the owner picks fixture files as the source of
   truth and a fail-on-mismatch rule, a disagreeing manifest id fails
   compose, naming both files. If the owner picks new manifests as
   the source of truth, the mismatch outcome follows that answer:
   error, warning, or no check. Tests pin only the picked branch.
4. **Build profiles (06-3).** Three profiles exist:
   `cotijuba-web`, `serra-web` and `flagship`. A web profile serves
   one destination. Its widget set is that destination set. The
   flagship widget set is the union of both destination sets, all six
   ids (`planning/src/phases/phase-06.md:48,124`). A test pins the
   union arithmetic from the two manifests, not from a hand-written
   flagship list. Profile ids match the existing `APP_VARIANT`
   values in `apps/app/src/config/env.ts`.
5. **Generator (06-4a, 06-4b).** `tools/compose` (new) runs as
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
     or plugin fails compose. How a fragment reaches
     `apps/app/app.config.ts` is conditional (intent.md). If the
     owner picks a plain JavaScript fragment beside that file, the
     loader reads that. If the owner picks inlined output, the
     generated values are inlined. Importing generated TypeScript
     from `app.config.ts` is not assumed in either branch.
   - One human-readable manifest JSON per profile, listing profile,
     destinations, included widgets with versions, excluded widgets,
     capabilities, native dependencies and routes.
   - An input checksum, computed from the manifest and profile
     inputs, stamped into the registry output and the manifest JSON.
   Composing a profile removes registry entries and route stubs that
   a previous profile left in the same generated tree. After a
   Cotijuba compose, a Serra compose leaves no Cotijuba-only stub
   and no Cotijuba-only registry import.
   `pnpm compose --check` regenerates to a temporary location and
   exits non-zero, naming the first differing file, when regeneration
   differs from the output on disk. Nothing outside the generator
   writes to `apps/app/src/generated/` or the route stub directory
   (`planning/src/phases/phase-06.md:86,124`).
6. **Widget strings and locales (06-2a, 06-2b, 06-4a).** Every
   user-facing string in a placeholder widget is an i18n key. No
   widget screen hardcodes a user-facing literal (D-14). Compose
   fails, naming the widget, the key and the missing locale, when a
   declared widget string lacks a translation in any of `en`,
   `pt-BR`, `es`, `fr`, `nl`, `de`. Where widget translations live
   is conditional (intent.md). If the owner picks the six app
   catalogs in `apps/app/src/i18n/locales/`, compose checks declared
   keys against those catalogs. If the owner picks widget-owned
   records, compose checks the merged records. Either branch fails
   on a missing locale in the picked source. The fail-fast rule here
   covers UI strings. Content fallback semantics in `SPEC.md`
   section 10a are not changed by this phase.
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
   set through a provider interface
   (`planning/src/phases/phase-06.md:76`). The provider source is
   conditional (intent.md). If the owner picks a fixture provider
   for Phase 06, 06-6 ships that provider and defines no endpoint
   contract. If the owner picks defining the endpoint contract now,
   06-6 adds that contract and its tests. A fixture may still serve
   as a test double in either branch. This spec assigns the endpoint
   to no later phase. The generated registry is the closed set. A
   flag for an excluded or unknown widget id is logged and ignored.
   A flag can only hide or reorder widgets already in the registry.
   A hostile fixture such as `{"tides": true}` served to the
   serra-web build renders no tides widget and logs the unknown id.
   This is tested in a unit test and shown in the gate PR. This
   requirement covers filtering and ordering only. It does not build
   destination selection, theme changes, or reload persistence.
8a. **Flagship destination switcher (conditional, 06-6b).** If the
   owner picks a web-only switcher for this phase and names how the
   choice persists (intent.md), the flagship web build lets a user
   switch between Cotijuba and Serra. The switch shows only the
   selected destination's widgets from the union registry. It
   applies the selected destination theme. The choice survives a
   reload by the mechanism the owner names. Unit tests pin
   selection, theme choice, persistence read-back, and fallback when
   a persisted value is missing or unknown. A Playwright smoke on
   the flagship web export switches destination, checks cards and a
   theme token, reloads, and checks the same selection persists. The
   smoke runs in a dedicated invocation that serves the flagship
   scratch export. It is excluded from the default e2e projects,
   which serve `apps/app/dist`. If the owner defers the switcher,
   06-6b does not land. The native
   picker decision stays open. The plan exit row for the switcher
   is blocked pending the D-07 owner answer in that branch.
9. **Exclusion assertions (06-7).** `tools/assert-exclusion.mjs`
   (new) runs per profile against a clean export in a separate
   scratch directory for that profile. It emits a markdown report
   artifact. The current `export:web` script is unchanged. It writes
   without source maps to `apps/app/dist` for the S1 and bundle scan
   steps. Evidence exports use external source maps in scratch
   directories outside `apps/app/dist`. No source-mapped export
   writes to `apps/app/dist`.
   Expected sets come from independent inputs, not from compose
   output. The script derives included and excluded sets from the
   authored destination manifests and profile definitions. Tests pin
   those derived sets to the literal sets in the table under
   Manifests and profiles. The script also fails if the compose
   manifest JSON disagrees with the independent sets. A compose
   change that adds an excluded widget and updates its manifest JSON
   to match therefore still fails. For each profile it asserts:
   - **Bundle coverage:** the script enumerates every emitted JS
     chunk and every external source map in the scratch export.
     Every emitted JS chunk is in the scanned set. Each such chunk
     has an external source map in the checked set. An unscanned
     chunk, a chunk with no checked map, or an unreadable file
     fails. An empty chunk set or an empty map set fails.
   - **Bundle contents:** zero occurrences of each excluded widget
     sentinel and zero occurrences of each excluded package path in
     every scanned JS chunk and every checked source map. Each
     included sentinel occurs at least once across the checked maps.
   - **Route files:** no exported HTML file exists under an excluded
     widget route prefix, for any of the six locale prefixes.
     Exported HTML exists under each included widget route prefix,
     for each locale. Rendered deep link proof is requirement 9a,
     not this script.
   - **Native config:** the composed flagship fragment and the
     per-profile manifest JSON each match the permission and plugin
     set derived from the authored widget manifests for the included
     set. Matching each other alone is not enough. Destination web
     profiles claim no native exclusion. That scope is D-06.
   The script exits non-zero and names the profile, widget and file
   on the first failed assertion class, and writes the report either
   way. A missing export directory or an empty bundle is a failure,
   never a pass, following `tools/bundle-scan/bundle-scan.mjs`.
   Tree shaking is never the mechanism. Exclusion comes from not
   importing (`planning/src/phases/phase-06.md:126`).
   A profile transition proof uses real exports. Compose
   `cotijuba-web`, export to a clean scratch directory, and assert.
   Then compose `serra-web` in the same tree with no manual cleanup.
   Export to a new clean scratch directory and assert again. The
   Serra pass has trails and guides routes and sentinels. It has no
   tides, transport, or local-services route or sentinel. This
   proves stale stubs from the first profile were removed.
9a. **Rendered excluded-route 404 (06-8).** A Playwright spec added
   in 06-8 serves each scratch destination export in a dedicated
   invocation. It is excluded from the default e2e projects, which
   serve `apps/app/dist`. It visits an excluded widget route in
   each export: a trails route on `cotijuba-web`, and a tides route
   on `serra-web`. Each visit shows the branded not-found view from
   `apps/app/src/app/+not-found.tsx`, with its title, description,
   and way back. A blank screen or a stuck spinner fails. File
   checks in requirement 9 do not prove this rendering.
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
   runs `compose --check`, exports each profile to its own clean
   scratch directory outside `apps/app/dist` with external source
   maps, and runs the exclusion assertions per profile. It runs the
   rendered 404 spec (9a) against the scratch destination exports.
   If 06-6b landed, it also runs the switcher smoke (8a) against the
   flagship scratch export. The existing S1 step is unchanged:
   `export:web` without external source maps to `apps/app/dist`,
   then the bundle scan on that directory. A workflow contract test
   pins the new steps, their order, the scratch directories, and the
   unchanged S1 step. That test is committed red first (plan.md
   06-8). The report and export logs upload as artifacts on failure.
   The deliberately broken build from plan.md (DEMO-06-1) turns this
   gate red, then green after revert, with both runs quoted
   (`planning/src/phases/phase-06.md:218`).
12. **Documentation (06-10).** `docs/widget-authoring.md` (new) covers
   the contract, boundaries, stories, the sentinel convention, and
   how to opt a widget into a destination. A flagship-versus-dedicated
   build policy note in the same file references D-06 and D-07 by id
   and status. The D-06 evidence entry in `planning/decisions.md`
   records the spike result or the blocker, after the 06-9 outcome
   is known. No decision status changes in this phase.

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

These literal sets pin the expected sets in tests. They are the
independent expectation for requirement 9. They are not copied from
generator output at test time.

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
guard against a vacuous pass on an empty or wrong export. Expected
sets come from authored inputs. Tests pin them to the literal table
above. The script must scan every emitted JS chunk and its external
source map. A partial map set is a failure. The Cotijuba to Serra
transition proof in requirement 9 uses the same generated tree for
both real exports. Each source-mapped profile export goes to its
own clean scratch directory outside `apps/app/dist`. The current
root scripts `export:web` and `export:web:serra` both write
`apps/app/dist`. They stay unchanged. CI runs the S1 export and the
bundle scan on that directory, and the scan rejects `.map` files.
The Atlas file from `EXPO_ATLAS=true` inlines env values and is a
secret artifact. It is never uploaded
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
  express. Requirement 3 tests only the mismatch branch the owner
  picks. Requirement 8a stays conditional and blocked pending the
  D-07 answer if the owner defers it.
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
  the tree. Requirement 8 is conditional on the owner answer in
  intent.md. It assigns the endpoint to no phase.
- **Export mechanics.** The phase assertions assume per-profile
  source-mapped exports (`planning/src/phases/phase-06.md:190-191`).
  The current root scripts export without `-s external` and share
  one output directory. `apps/app/app.config.ts` also records that
  SDK 58 enables async routes on web by default, so JS is split per
  route. The phase positive test that each included sentinel appears
  exactly once per export (`planning/src/phases/phase-06.md:197`)
  is therefore not a stable criterion. Requirement 9 asserts at
  least one occurrence in source maps instead. Adding `-s external`
  to the shared `export:web` script is not an option. CI runs the S1
  export and then the bundle scan on `apps/app/dist`. The scan
  rejects `.map` files. Source-mapped evidence exports therefore use
  scratch directories outside `apps/app/dist`. Requirement 11 pins
  that split in CI.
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
- A native destination picker. Requirement 8a covers a web switcher
  only if the owner picks it. The native picker decision stays open.
- Picking an owner question from intent.md. Conditional requirements
  implement only the branch the owner picks.
