# Spec: Phase 06 widget contract, compiler and two destination builds

- **Intent:** [intent.md](intent.md)
- **Scope:** PR units 06-1 to 06-10 from
  `planning/src/phases/phase-06.md:69-80`. Sub-units 06-2a/06-2b and
  06-4a/06-4b split their parent units. Unit 06-6b is in scope
  (requirement 8a). The 12 open questions in intent.md are settled
  under D-25 (2026-12-12). Each requirement below is observable by a
  test or a command. Proposed paths may change with the
  implementation, except where the phase page or an approved
  decision fixes them.

## Requirements

1. **Widget contract SDK (06-1).** `packages/widget-sdk` exports a
   zod-validated `WidgetManifest` and `WidgetManifest` type, plus
   `defineWidget` and `defineDestination` helpers with literal-type
   inference for `id` (`planning/src/phases/phase-06.md:71,90-103`).
   The manifest carries `id`, `version`, `capabilities`, `nativeDeps`,
   `configSchema`, `routes` (pattern and title key), `cards`,
   `stringKeys` and `stories`. The
   `id` matches `^[a-z][a-z0-9-]*$`. The closed widget id set is
   `places`, `transport`, `tides`, `local-services`, `trails`,
   `guides` (`docs/glossary.md`). Capability values come from the
   closed set `location`, `maps`, `offlineMaps`. `camera` is dropped
   until a widget needs it. The capability to permission and
   config-plugin mapping is owned in `@guia-la/widget-sdk` and
   reviewed by seniors. `nativeDeps` entries are validated against
   each widget's `package.json` dependencies. Required fields are
   `id`, `version`, `capabilities`, `nativeDeps`, `configSchema`
   (zod), `routes`, `cards`, `stringKeys` and `stories`.
   `analyticsEvents` is optional and must stay empty until the owner
   decides analytics (approval-list item 13). `SPEC.md` section 6 is
   updated to match in 06-1. That PR needs D-24 review because
   `SPEC.md` is a governance file. Type tests pin that a misspelled
   `id` or an unknown capability fails `tsc`. Schema tests pin that
   an invalid manifest fails with the field named.
2. **Placeholder widgets (06-2a, 06-2b).** Six packages exist under
   `packages/widgets/` (new): `places`, `transport`, `tides`,
   `local-services`, `trails`, `guides`. Package names are
   `@guia-la/widgets-<id>`, under the `packages/widgets/*` workspace
   glob. Each package has one screen,
   four states (loading, empty, error, offline), one Storybook story,
   and one sentinel export of the form
   `export const __GUIA_WIDGET_<ID>__ = true`
   (`planning/src/phases/phase-06.md:72,120-122`). Placeholder screens
   make no network call and hold no business logic. Each screen
   renders through `@guia-la/ui` primitives only. The placeholder
   `places` widget sits beside the existing journey in
   `apps/app/src/app/[locale]/places/`, under the visible widget
   namespace at `/<locale>/widgets/places`. The existing journey at
   `/<locale>/places` stays untouched until Phase 08 cuts
   `/<locale>/places` over. A test per widget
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
   `destinations/<slug>/destination.ts` is the source of truth for
   widget selection. `packages/fixtures/<slug>/destination.json`
   keeps content. Compose fails when slug or locales disagree
   between them, naming both files. `apps/app/app.config.ts` and
   `apps/app/src/config/env.ts` only read the selected profile.
   Tests pin this fail-on-disagreement case.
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
   - Route stubs for included widgets only, under
     `apps/app/src/app/[locale]/(widgets)/widgets/<id>/`, so the URL is
     `/<locale>/widgets/<id>`. Stubs are keyed off each widget's
     `routes[].pattern`. The locale prefix follows D-14. The
     `(widgets)` group does not appear in URLs, but the visible
     `widgets` segment does, so a stub cannot collide with the
     hand-written `/<locale>/places` route or overwrite its exported
     HTML. Excluded widgets get no stub. Expo Router discovers a route
     only when the widget is included. A planned generator test (06-4a,
     red first) asserts that generated route patterns never collide
     with hand-written routes, including `/<locale>/places`; a
     colliding pattern fails compose naming the pattern and the
     hand-written route. Phase 08 cuts `/<locale>/places` over.
   - Merged widget catalogs per locale under
     `apps/app/src/generated/`, built from each included widget's
     `locales/{en,pt-BR,es,fr,nl,de}.json` with keys under
     `widgets.<id>.`. The generator never writes the hand-authored catalogs
     in `apps/app/src/i18n/locales/`. Unit 06-4b wires the generated
     catalogs into `apps/app/src/i18n/index.ts`.
   - Composed config: permissions and config plugins derived from
     selected widgets, from their declared `capabilities` and
     `nativeDeps` only. An undeclared permission or plugin fails
     compose. The generator writes plain JavaScript beside
     `apps/app/app.config.ts` as `app.config.generated.js`, required
     from it. Nothing generated is inlined into the hand-written
     file.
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
   differs from the output on disk. What on disk means, and the
   order of compose and check, depends on the generated output
   branch picked in plan.md 06-4b. In the committed output branch,
   the check runs before any step that writes generated output, so
   it compares fresh regeneration with the committed files a clean
   checkout received. A compose write never runs before that check
   in the same chain. In the git-ignored branch, no committed output
   exists to compare, so the check only proves that regeneration
   matches output just written in the same tree. That branch proves
   a clean tree builds because compose runs first. It does not
   prove drift against committed files. Nothing outside the
   generator writes to `apps/app/src/generated/` or the route stub
   directory (`planning/src/phases/phase-06.md:86,124`).
6. **Widget strings and locales (06-2a, 06-2b, 06-4a).** Every
   user-facing string in a placeholder widget is an i18n key. No
   widget screen hardcodes a user-facing literal (D-14). Compose
   fails, naming the widget, the key and the missing locale, when a
   declared widget string lacks a translation in any of `en`,
   `pt-BR`, `es`, `fr`, `nl`, `de`. Each widget package ships its
   own `locales/{en,pt-BR,es,fr,nl,de}.json`, with keys under
   `widgets.<id>.`. At compose time, the generator
   fails if any widget key already exists in any app catalog under
   `apps/app/src/i18n/locales/`. The generator emits merged catalogs under
   `apps/app/src/generated/` and never writes the hand-authored
   catalogs in `apps/app/src/i18n/locales/`. Unit 06-4b wires the
   generated catalogs into `apps/app/src/i18n/index.ts`. Today
   `tools/i18n-check/i18n-check.mjs` reads only
   `apps/app/src/i18n/locales/*.json`, so unit 06-2a extends it (red
   test first) to also validate `packages/widgets/*/locales/*.json`.
   A missing widget key then fails `i18n:check` as well as compose,
   naming the widget, key and locale. The fail-fast rule here
   covers UI strings. Content fallback semantics in `SPEC.md`
   section 10a are not changed by this phase.
7. **Boundary enforcement (06-5).** Widget-to-widget imports fail
   lint, including deep imports into another widget package.
   App-to-widget imports fail lint outside
   `apps/app/src/generated/` and the generated route stubs. A widget
   may import only `@guia-la/widget-sdk`, `@guia-la/ui`,
   `@guia-la/core`, `@guia-la/map`, `@guia-la/api-client` and
   `@guia-la/contracts`
   (`planning/src/phases/phase-06.md:75`), plus the rendering
   platform by its exact names, `react` and `react-native`
   (added for Phase 08 screens, which need hooks and layout views;
   `react-dom`, `react-native-web` and deep paths still fail). The rule covers every file
   under `packages/widgets/**`, including test files (`*.test.*`)
   and stories (`*.stories.*`). A widget file may import its own
   package by a relative path that stays inside that package (for
   example `./screen` from a test or story in the same package) or
   by its own package name. A test or story file in a widget package
   may also import `@guia-la/testing` and its subpaths, for example
   `@guia-la/testing/render`. A production widget file may not
   import `@guia-la/testing`. These allowances do not relax the
   bans above: a test or story still fails lint for an import of
   another widget package, by name, by deep path, or by relative
   path into that package. Wildcard re-exports of a widget package
   fail the same lint. The base mechanism is ESLint
   `no-restricted-imports` in `eslint.config.js`, following the
   existing blocks for `packages/contracts` and `packages/api-client`,
   plus the existing `no-restricted-syntax` selectors in
   `eslint.config.js` (the `RESTRICTED_SYNTAX` forms for `require()`,
   `import()` and `import()` types), extended for widget packages so
   the planned dynamic-import test case is caught by lint.
   Boundary enforcement is ESLint only for v1. Dependency-cruiser is
   not added. Unit 06-5b is dropped unless a gap is found. This gate lands before or with the first widget
   package (06-2a in plan.md), following guardrails first in
   `AGENTS.md`. Red tests plant one widget-to-widget import and one
   app import outside `generated/`; each fails with file and line.
   Allowed cases pass in the same tests: a `./screen` import from a
   test and a story in the same widget, and an
   `@guia-la/testing/render` import from a test. A relative import
   into another widget from a test fails, and a production import
   of `@guia-la/testing` fails.
8. **Runtime flags (06-6).** The app fetches a per-destination flag
   set through a provider interface
   (`planning/src/phases/phase-06.md:76`). Phase 06 uses a fixture
   provider with the same shape as the existing flag surface:
   `destinationDataSchema.flags` in
   `packages/contracts/src/destination.ts` is a record of booleans,
   served by `GET /v1/destinations/:slug` in
   `apps/api/src/routes/v1/destinations.ts`. Phase 06 defines no new
   endpoint. Phases 07 and 08 reconcile the fixture provider with
   that served shape.
   The generated registry is the closed set. A
   flag for an excluded or unknown widget id is logged and ignored.
   A flag can only hide or reorder widgets already in the registry.
   A hostile fixture such as `{"tides": true}` served to the
   serra-web build renders no tides widget and logs the unknown id.
   This is tested in a unit test and shown in the gate PR. This
   requirement covers filtering and ordering only. It does not build
   destination selection, theme changes, or reload persistence.
8a. **Flagship destination switcher (06-6b).** A web-only switcher
   demo is in scope in this phase. The flagship web build lets a
   user switch between Cotijuba and Serra. The switch shows only the
   selected destination's widgets from the union registry. It
   applies the selected destination theme. The choice persists in
   `localStorage`, and survives a reload. A `?d=<slug>` URL parameter
   wins over `localStorage`. The native picker waits for Phase 10.
   D-07 itself stays `proposed`. Unit tests pin
   selection, theme choice, `localStorage` read-back, fallback when
   a persisted value is missing or unknown, and `?d=<slug>` winning
   over `localStorage`. A Playwright smoke on
   the flagship web export switches destination, checks cards and a
   theme token, reloads, and checks the same selection persists. The
   smoke runs in a dedicated invocation that serves the flagship
   scratch export. It is excluded from the default e2e projects,
   which serve `apps/app/dist`. The reload in that smoke is a direct
   load of the URL the picker leaves in the address bar. Unit 06-6b
   names that URL before coding. The smoke passes only if a direct
   load or reload of that exact URL on the flagship scratch export
   renders the selected destination. If no exported HTML file
   exists for that URL, 06-6b lands the serving change it needs in
   that unit, with a red test at that URL, and enables it in its
   dedicated invocation. In that case the serving change lands in
   06-6b, not in 06-8. In-app navigation alone is not reload proof.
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
9a. **Rendered excluded-route 404 (06-8, serving owned here).**
   06-8 owns serving the branded fallback and the tests that prove
   it. The serving change edits
   `tools/story-server/story-server.mjs` and
   `tools/story-server/story-server.test.ts`, committed red first.
   Today that server returns plain text `not found` for a route
   with no HTML file
   (`tools/story-server/story-server.mjs:80-82`), and requirement 9
   requires that no HTML file exists under an excluded route
   prefix. Changing the export root alone therefore leaves the
   deep link with the plain response. The fix is a server fallback,
   named here. In-app navigation from another page is not accepted
   as a substitute, because it never loads the requested URL.
   The fallback is opt-in. Only the dedicated scratch invocations
   in this requirement (and 06-6b in the case in requirement 8a)
   enable it. Default serving for every other consumer is
   unchanged. Serving order is: an exported file or directory
   index wins first. Next, an extensionless route with a matching
   exported `.html` file wins, as today
   (`tools/story-server/story-server.mjs:68-75`). Only then, when
   neither exists, the requested path has no filename extension,
   and the export root has `+not-found.html`, the server returns
   that file at the requested URL with status 404 and an HTML
   content type. The URL does not change. There is no redirect to
   `/+not-found`. A missing path with a filename extension still
   returns the plain 404. If the root has no `+not-found.html`,
   the plain 404 stands, and this requirement fails for that
   export. The existing containment checks apply to the fallback
   file. The root `+not-found.html` file is not HTML under an
   excluded widget route prefix, so the requirement 9 file checks
   still pass.
   A Playwright spec added in 06-8 serves each scratch destination
   export in a dedicated invocation with the fallback enabled. It
   is excluded from the default e2e projects, which serve
   `apps/app/dist`. It loads an excluded widget route URL directly
   in each export: a trails route on `cotijuba-web`, and a tides
   route on `serra-web`. It asserts the address bar still shows
   that requested URL. Each load shows the branded not-found view
   from `apps/app/src/app/+not-found.tsx`, with its title,
   description, and way back. A blank screen or a stuck spinner
   fails. File checks in requirement 9 do not prove this
   rendering.
   Sweep of the other direct loads: the existing unknown-route
   journey visits `/+not-found`
   (`apps/app/e2e/journeys.spec.ts:67-76`). That URL resolves
   through the existing extensionless mapping to its exported
   file. It stays unchanged in the default e2e projects and does
   not count as proof for this requirement, because its file
   exists. Direct loads of included routes (home, locale lists,
   and place details in `journeys.spec.ts`, `no-js.spec.ts` and
   `backend-down.spec.ts`, and the app a11y pages) keep their
   exported HTML by the serving order above, with the fallback
   disabled or never reached. No other journey in this phase
   loads a URL with no exported HTML file, except the 06-6b
   reload case in requirement 8a.
10. **Native exclusion spike (06-9).** The S5 spike is recorded as
    blocked in this phase and run later. It stays blocked until
    `extra.eas.projectId` is set in `apps/app/app.config.ts`
    (`eas init` was pending on 2026-12-12) and a native build route is available.
    `EXPO_TOKEN` exists as a GitHub secret (created 2026-12-12), but
    that alone is not a build route and does not mean S5 is ready.
    No cloud spend without the owner under D-08. Update 2026-12-15
    (#96): the project ID is set and EAS builds run. S5 has not run; it
    still depends on 06-4a and owner approval of any cloud build. The
    record in
    `docs/spikes/S5-native-exclusion.md` (new) states the blocker and
    what unblocks it, plus an evidence entry against D-06. When it
    runs, one widget with one native dependency is the whole spike:
    the generator writes `expo.autolinking.exclude` for that one
    module into a generated `package.json`, with before and after
    diffs of `npx expo-modules-autolinking resolve` output and of
    prebuild files (`settings.gradle`, `Podfile.lock`,
    `AndroidManifest.xml`). No general native exclusion mechanism
    lands in this phase.
11. **CI wiring (06-4b for the exclusion steps, 06-8 for the
   rest).** The workspace job is the chosen gate job for the new
   steps. It is already in the Fast gate `needs` list. The a11y job
   is not in that list, so no required proof lives only there. The
   per-profile compose, `compose --check`, scratch export, and
   exclusion assertion steps land in 06-4b, in the same PR as the
   first app import of generated output, so no generated
   destination build merges without them running in CI. Unit 06-8
   adds the Chromium provisioning and Playwright invocations below
   on top of those steps. The workspace job gains Chromium
   provisioning before any Playwright step: resolve the pinned
   Playwright version, cache the browser directory, and install
   Chromium with its system dependencies, as the e2e job does today
   (`.github/workflows/ci.yml:268-277`). The workspace job has no
   such steps today (`.github/workflows/ci.yml:42-178`). The
   contract test, extended in plan.md 06-8, pins the provisioning
   steps and their place before the first Playwright step. If the
   measured first run exceeds the workspace job timeout, the steps
   move to a new job proved in the same PR, with the same Chromium
   provisioning and a Fast gate `needs` entry in that PR. That
   measured timeout is the only split trigger.
   Order follows the branch picked in 06-4b. In the committed
   branch, `compose --check` for the committed default profile
   runs first on the clean checkout, before any compose write in
   the job. That pre-write check is the drift proof and is kept
   as separate evidence. Then, per profile in cotijuba, serra,
   flagship order with no manual cleanup between destination
   profiles, the job composes, runs `compose --check` for that
   profile against the output just written (post-compose check,
   separate per-profile evidence, not drift proof), exports to
   its own clean scratch directory outside `apps/app/dist` with
   external source maps, and runs the exclusion assertions. In
   the git-ignored branch, each profile composes first, then
   runs the same post-compose `compose --check` for that
   profile, then exports and asserts. No pre-write drift check
   is claimed in that branch. In both branches `compose` and
   `compose --check` pass for all three profiles
   (`planning/src/phases/phase-06.md:212`). The job runs the rendered 404 spec (9a)
   against the scratch destination exports in its dedicated
   invocations. It also runs the 06-6b switcher smoke
   (8a) against the flagship scratch export, under the same
   Chromium provisioning. The existing S1 step is unchanged:
   `export:web` without external source maps to `apps/app/dist`,
   then the bundle scan on that directory. The new steps run
   after the existing S1, bundle scan, and credentials steps in
   the workspace job. Those steps keep reading the default export
   and the default generated tree exactly as today, and no later
   step in that job reads the generated tree after the per-profile
   sequence has run. A workflow contract
   test pins the new steps, their branch order, the scratch
   directories, the Chromium provisioning, and the unchanged S1
   step. The contract test cases for the per-profile exclusion
   steps are committed red first in 06-4b, before its workflow
   edit. Unit 06-8 extends the same test for the Chromium and
   Playwright steps, committed red first before its workflow edit.
   The assertion report and the per-profile manifest JSON upload
   as artifacts on every run, pass or fail, for each file that
   run produced. A run that fails before a profile step runs
   produces no artifact for that profile. In the git-ignored
   output branch, the default-profile compose step runs before
   lint, so DEMO-06-1, which fails at lint, still uploads that
   profile's manifest JSON. The export logs upload only on failure.
   DEMO-06-1 is proved in CI, not only locally. CI runs only on
   pull requests and pushes to main
   (`.github/workflows/ci.yml:3-6`), so a scratch branch off the
   06-8 head is opened as a throwaway pull request with the
   06-8 PR branch as its base. That run turns the Fast gate red
   in the workspace job at the lint step, which names the
   planted import, with no check suppressed. The assertion
   failure is proved without suppression by a local direct run
   on a real Serra export (compose, export, and assertion
   invoked directly on the scratch tree with the lint rule
   intact; never pushed) and by the committed
   06-7 assertion tests, which CI runs in the workspace job.
   The assertion steps passing in the green run, with the same
   arguments pinned by the contract test, prove the wiring in
   CI. A CI run that suppresses the boundary rule to reach the
   assertion step is not part of this plan and is not
   authorized here; it would need recorded owner approval under
   approval-list item 7 first. After the throwaway pull request
   is closed and its scratch branch is deleted, a green CI run
   rerun on the unmodified 06-8 head at the same SHA follows
   the revert. Each run identifier is quoted in the 06-8 PR
   evidence, with the job name, the step name, and the exit
   outcome. Local lint and assertion runs, and the contract
   test, are supporting evidence only
   (`planning/src/phases/phase-06.md:218`).
   The other phase demonstrations (a misspelled widget id, a
   hostile flag set, a string missing one locale
   at `planning/src/phases/phase-06.md:201-206`) are proved by
   committed tests that CI runs in the workspace job: generator
   tests for the compose failures, and the flags unit test for
   the hostile set. Each is committed red first and quoted in its
   unit PR. The hostile flag screenshot is collected in 06-8 from
   the Serra scratch export and quoted as gate evidence. None of
   those three is claimed as a separate Fast gate red run.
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

The items below marked settled under D-25 (2026-12-12) in intent.md
are settled. Items not marked settled are not settled by this spec.

- **Contract fields (settled under D-25).** The v1 contract requires
  `id`, `version`, `capabilities`, `nativeDeps`, `configSchema`
  (zod), `routes`, `cards`, `stringKeys` and `stories`.
  `analyticsEvents` is optional and must stay empty until the owner
  decides analytics (approval-list item 13). Capabilities are
  `location`, `maps` and `offlineMaps`. `camera` is dropped until a
  widget needs it. `SPEC.md` section 6 is updated to match in 06-1,
  under D-24 review.
- **Route shape (settled under D-25).** Stubs go under
  `apps/app/src/app/[locale]/(widgets)/widgets/<id>/`, so the URL is
  `/<locale>/widgets/<id>`, keyed off each widget's `routes[].pattern`.
  The locale prefix follows D-14. The `(widgets)` group does not
  appear in URLs, but the visible `widgets` segment does, so a stub
  cannot collide with the hand-written `/<locale>/places` route. A
  planned generator test asserts generated patterns never collide
  with hand-written routes. Phase 08 cuts `/<locale>/places` over.
- **Destination and profile truth (settled under D-25).**
  `destinations/<slug>/destination.ts` decides widget selection.
  `packages/fixtures/<slug>/destination.json` keeps content. Compose
  fails when slug or locales disagree. `apps/app/app.config.ts` and
  `apps/app/src/config/env.ts` only read the selected profile.
  Requirement 8a is in scope as 06-6b. D-07 stays `proposed`.
- **Composed app config (settled under D-25).** The generator writes
  plain JavaScript beside `apps/app/app.config.ts` as
  `app.config.generated.js`, required from it. Nothing generated is
  inlined into the hand-written file. This keeps the self-contained
  rule that `apps/app/app.config.ts` states and
  `apps/app/src/config/app-config.test.ts` pins.
- **Two `places` screens (settled under D-25).** The placeholder
  `places` widget sits beside the existing journey in
  `apps/app/src/app/[locale]/places/`, under the visible widget
  namespace at `/<locale>/widgets/places`. The existing journey at
  `/<locale>/places` stays untouched until Phase 08 cuts
  `/<locale>/places` over.
- **Missing `@guia-la/map`.** Requirement 7 allows widgets to import
  `@guia-la/map`. No such package exists in this repo. The map
  contract is Phase 08 work (`SPEC.md` section 8, D-05). The allowlist
  also omits `@guia-la/fixtures`, which the app data seam in
  `apps/app/src/data/destination.ts` uses today.
- **Phase 07 sequencing (settled under D-25).** Phase 06 uses a
  fixture flag provider with the same shape as the existing flag
  surface: `destinationDataSchema.flags` in
  `packages/contracts/src/destination.ts` is a record of booleans,
  served by `GET /v1/destinations/:slug` in
  `apps/api/src/routes/v1/destinations.ts`. Phase 06 defines no new
  endpoint. Phases 07 and 08 reconcile the fixture provider with
  that served shape. Phase 07 code (`apps/api`, `packages/contracts`,
  `packages/api-client`) already exists in this tree.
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
- **Workspace shape (settled under D-25).** Package names are
  `@guia-la/widgets-<id>`. The `packages/widgets/*` glob goes in
  `pnpm-workspace.yaml`, with the lockfile change. Future dependency
  changes of this kind, including zod for `@guia-la/widget-sdk`, are
  eligible under D-25(b), settled in each implementation PR when its
  license, maintenance and `pnpm audit` checks pass.
- **Generated output.** The phase page puts generator output in a
  git-ignored directory regenerated in CI
  (`planning/src/phases/phase-06.md:50`). `compose --check` then has
  no committed output to diff against, only output regenerated
  earlier in the same CI job. Other generated files in this repo,
  such as `packages/contracts/openapi.json`, are committed and
  snapshot-tested. Requirement 5 and plan 06-4b split the check
  order and the red case by branch, because one order cannot serve
  both. Committed output is checked before any write. Ignored
  output is composed before any consumer runs.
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
  only. The native picker waits for Phase 10.
- Real analytics events. `analyticsEvents` must stay empty until the
  owner decides analytics (approval-list item 13).
