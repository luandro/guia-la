# Intent: Phase 06 widget contract, compiler and two destination builds

- **Problem:** White-label support must change what is compiled into a
  build. In the legacy app it changed only what the UI showed. Feature
  flags hid screens while every feature stayed in the public bundle
  (`planning/src/phases/phase-06.md:27`). Runtime hiding is not
  exclusion. A reviewer cannot tell from such a build which widgets
  ship, which routes exist, or which permissions are present.
- **Outcome:** A destination manifest decides the widget set at build
  time. The generator emits explicit imports for included widgets
  only. Automated assertions prove that excluded widgets are absent
  from destination web bundles, source maps and route output. Runtime
  flags can hide or reorder compiled widgets. They cannot add one.
  The proof uses cheap placeholder widgets, before real features
  depend on the contract
  (`planning/src/phases/phase-06.md:17,31,210`).
- **Affected users and systems:** Visitors get a smaller Cotijuba web
  build and a Serra demo build, each with only its own widgets.
  Destination operators get a build whose contents match the manifest.
  Developers and agents add a widget through one contract, one
  sentinel, one story and one manifest entry. Reviewers read the
  per-profile manifest JSON and the exclusion report. Phase 08 builds
  real widget verticals inside this container
  (`planning/src/phases/phase-06.md:249-256`).
- **Starting point in this repo:** `packages/widget-sdk/src/index.ts`
  is an empty stub. There are no placeholder widget packages, no
  `destinations/` or `profiles/` directories, no `tools/compose`
  generator and no `apps/app/src/generated/` output. `tools/README.md`
  reserves `tools/compose` for this phase. Three build variants
  already exist through `APP_VARIANT` in `apps/app/app.config.ts` and
  `apps/app/src/config/env.ts`: `flagship`, `cotijuba-web` and
  `serra-web`. In `apps/app/app.config.ts`, `flagship` maps to the
  single destination `cotijuba` today. Root scripts already export
  Cotijuba web and Serra web (`package.json`: `export:web`,
  `export:web:serra`) into the same `apps/app/dist` directory. There
  is no flagship web export script. The app already has a
  fixture-backed Places journey at
  `apps/app/src/app/[locale]/places/`, outside any widget package.
  App strings live in six catalogs under
  `apps/app/src/i18n/locales/`, checked by
  `tools/i18n-check/i18n-check.mjs`. `packages/contracts`,
  `packages/api-client` and `apps/api` from Phase 07 already exist in
  this tree. `packages/map` (`@guia-la/map`) does not exist yet.
- **Constraints:**
  - D-06 (`approved`, owner, 2026-11-21): prove JS and route exclusion
    for two web profiles with negative assertions. Compose
    permissions and config for the flagship. Per-destination native
    exclusion is a one-module spike only. A general native mechanism
    is deferred until a partner native app is approved
    (`planning/decisions.md`, D-06;
    `planning/src/phases/phase-06.md:23`).
  - D-14 (`approved`): locales `en`, `pt-BR`, `es`, `fr`, `nl`, `de`
    are all required. No hardcoded user-facing string. Compose fails
    on a widget string that lacks any locale
    (`SPEC.md` section 10a;
    `planning/src/phases/phase-06.md:71,74`).
  - D-15 (`approved`): intent, then spec, then plan. Gates land before
    or with the first feature that needs them. Each PR commits its
    failing test first and quotes the red and green runs.
  - D-08 (`approved`): free tiers only. The optional native spike
    needs human approval before any build spend
    (`planning/src/phases/phase-06.md:65,239`).
  - D-02 (client stack) and D-07 (one flagship app) are `proposed`
    in `planning/decisions.md`. This phase does not upgrade them.
  - D-24 (`approved`): merges follow `AGENTS.md`. Dependency and
    lockfile changes, weakened gates, and decision status changes
    stay on the stop list and need the owner.
  - Approval-list items 5 (spend), 7 (weakening a check), 9
    (governance and workflow files), 11 (deploys) and 12 (failing
    tests) still apply (`docs/security/APPROVAL-LIST.md`).
- **Open questions:**
  - **Owner:** Does the placeholder `places` widget replace the
    existing journey in `apps/app/src/app/[locale]/places/`, or sit
    beside it under a different route? `places` is included in both
    destinations, so it has no negative exclusion case either way.
  - **Owner:** What shape do generated widget routes take? The phase
    page proposes `apps/app/src/app/(widgets)/`. D-14 requires
    locale-prefixed routes such as `/pt-BR/places/...`. Confirm the
    stub path that satisfies both.
  - **Owner:** Which file is the source of truth for destinations and
    profiles? The phase page proposes new `destination.ts` and
    profile files. The repo already selects variants in
    `apps/app/app.config.ts` and `apps/app/src/config/env.ts`, and
    fixture destinations in `packages/fixtures/cotijuba/destination.json`
    and `packages/fixtures/serra/destination.json`. State which one
    wins on disagreement, and whether compose must fail on a mismatch.
  - **Owner:** How does composed config reach `apps/app/app.config.ts`?
    That file is self-contained because the Expo config loader
    transpiles only that file. A generated fragment imported from it
    breaks that rule unless the fragment is plain JavaScript beside
    it, or the composed output is inlined.
  - **Owner:** Approve the widget package names
    (`@guia-la/widgets-<id>` in the phase illustration), the
    `packages/widgets/*` workspace glob in `pnpm-workspace.yaml`, and
    the resulting lockfile change. `packages/*` does not cover nested
    widget packages today.
  - **Owner:** Who owns the capability to permission and config-plugin
    mapping for `location`, `maps`, `offlineMaps` and `camera`? The
    phase schema lists `camera`. The `SPEC.md` example does not.
    Also confirm how `nativeDeps` entries are validated.
  - **Owner:** Which fields does the v1 contract require? `SPEC.md`
    section 6 requires `stories` and `analyticsEvents`. The phase
    schema in `planning/src/phases/phase-06.md:94-101` has neither,
    and types `configSchema` as a plain record. Real analytics events
    also touch approval-list item 13.
  - **Owner:** Where do widget string keys and translations live?
    Options are keys in the existing app catalogs, checked by compose
    against declared keys, or widget-owned records merged by the
    generator. The phase schema declares no `stringKeys` field.
  - **Owner:** Confirm D-07 scope for this phase. The flagship gets a
    destination switcher in the phase QA journeys, but D-07 is
    `proposed`. Is a web-only switcher demo in scope here, with the
    native picker left to Phase 10? Also state how the choice
    persists across reloads.
  - **Owner:** Phase 07 code already exists in this tree, and no flag
    endpoint exists in `packages/contracts`. Does the runtime flags
    client still take a fixture provider in Phase 06, with the API
    endpoint handed to Phase 07, or does Phase 06 define the endpoint
    contract now?
  - **Owner:** Approve adding dependency-cruiser as a new dependency,
    or run boundary enforcement in ESLint only for v1? The phase page
    names both. A new dependency is a D-24 stop-list change.
  - **Owner:** Run the S5 native spike in this phase, or record it as
    explicitly blocked? The gate accepts either, but the record must
    say what is needed. Any cloud build spend needs a yes under D-08.
