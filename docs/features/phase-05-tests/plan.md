# Plan: Phase 05 tests, regression traps and security guardrails

Spec: [spec.md](spec.md). PR units follow the phase task table; proposed
paths may change with the implementation
([phase-05.md:64-76](../../../planning/src/phases/phase-05.md#L64)). Every
row names what the repo already has before naming what this phase adds, so no
task rebuilds an existing gate. Each gate names the failure class it catches
([decisions.md:124](../../../planning/decisions.md#L124)).

## PR units

| PR | Depends on | Already covered | Gap this phase adds | Governance, evidence, risk |
| --- | --- | --- | --- | --- |
| 05-1 | Phase 04 | `ThemeProvider`/`useTheme` and the story decorator ([ThemeProvider.tsx](../../../packages/ui/src/theme/ThemeProvider.tsx), [story-frame.tsx](../../../packages/ui/src/components/story-frame.tsx)); validated fixture loader ([loader.ts](../../../packages/fixtures/src/loader.ts), [parse.ts](../../../packages/fixtures/src/parse.ts)); generic `vi.useFakeTimers` in one hook test ([use-destination.test.ts:28](../../../apps/app/src/hooks/use-destination.test.ts#L28)); three Vitest projects ([vitest.config.ts:15-38](../../../vitest.config.ts#L15)). | New `packages/testing`: `renderWithTheme`, `loadFixture`, `belemInstant`/`belemDateKey`, `networkFail` (down/slow/hang). Add the package to the workspace and Vitest; include `.tsx` in the packages project, the only project without it ([vitest.config.ts:20](../../../vitest.config.ts#L20)); pin the host `TZ` in a setup file (UTC; see Implementation notes). The package ships subpath exports (`.`, `/network`, `/fixtures`, `/belem`, `/clock`, `/render`) so a consumer loads only the helpers it imports, with `vitest` and the React stack declared as optional peers. `happy-dom` 21.0.4 becomes a direct root devDependency — transitive today — so the lockfile changes; no `@testing-library/react` is added. | No workflow. Evidence: helper unit tests, including 21:30 on 31 December resolving to that local day; a consumer test that imports the package by name; `pnpm test`. Risk: a new package and lockfile churn; a helper that hides react-native-web instead of exercising it ([phase-05.md:66](../../../planning/src/phases/phase-05.md#L66)). |
| 05-2 | 05-1 | Journey reducer with an 8 s deadline, empty/error/retry and a non-gating offline flag ([journey.ts:16-92](../../../apps/app/src/state/journey.ts#L16), [journey.test.ts](../../../apps/app/src/state/journey.test.ts)); attempt driver tests for hang/cancel/reject ([use-destination.test.ts:26-120](../../../apps/app/src/hooks/use-destination.test.ts#L26)); static-markup tests asserting one `h1` for empty and error ([journey-ui.test.ts:1-40](../../../apps/app/src/components/journey-ui.test.ts#L1)); `StateMatrix.stories.tsx`. | Full matrix render and interaction assertions on the DOM environment 05-1 installs: loading, empty, error (`timeout` and `load`), offline hint, loaded, and “retry fires and returns to loading”, which the reducer already handles ([journey.ts:81-89](../../../apps/app/src/state/journey.ts#L81)). No `.tsx` discovery work: the app project already includes it ([vitest.config.ts:26](../../../vitest.config.ts#L26)). | No workflow. Evidence: red first (a removed retry control fails), then `pnpm test` green. Risk: assertions on markup instead of behavior; react-native-web event quirks ([phase-05.md:67](../../../planning/src/phases/phase-05.md#L67)). |
| 05-3 | 05-1 | Synthetic place sets for Cotijuba (7) and Serra (5), validated by zod ([domain.ts:1-110](../../../packages/core/src/domain.ts#L1)); the i18n completeness check names locale and key ([i18n-check.mjs:1-12](../../../tools/i18n-check/i18n-check.mjs#L1)); the journey already prevents an unbounded spinner; `net.ts` keeps `navigator.onLine` as a hint only ([net.ts:1-16](../../../apps/app/src/lib/net.ts#L1)). | Boat and tide schemas plus fixture JSON; `packages/testing/regressions/` with the six named traps; the `d14-hardcoded-string` rule fixture; the pending mechanism for `legacy-62` and `legacy-64`; a trap-index document that pins each activation contract — `nextDeparture` in `packages/core/src/transport.ts` and `resolveTideDay` in `packages/core/src/tides.ts`, exported through `@guia-la/core`, implemented server-side and consumed by the widget through the API. The index is the contract Phase 08 implements; Phase 08's plan must import those exact paths. | No workflow. Evidence: every active trap red then green; each pending guard passes now, then fails against a temporary stub that exports exactly the pinned name (stub removed after the run); fixtures validate. Risk: scope creep into Phase 08 logic; a guard probing a path Phase 08 never creates ([phase-05.md:68,80,106-115](../../../planning/src/phases/phase-05.md#L68)). |
| 05-4 | 05-1 | `@playwright/test` 1.65.1 is pinned; `pnpm s1` exports the web app and asserts title/OG/hreflang in raw HTML ([s1-assert.sh:1-60](../../../scripts/s1-assert.sh#L1)); the story server and `webServer` pattern exist ([playwright.visual.config.ts:40-46](../../../playwright.visual.config.ts#L40), [tools/story-server](../../../tools/story-server)). There is no `apps/app/e2e/` and no Playwright E2E config. | `apps/app/e2e/` and a Chromium E2E config with a JavaScript-disabled project and `timezoneId: "America/Belem"`; home, list and detail journeys on fixtures; the backend-down journey through `networkFail` with a 5 s budget; the hanging-load assertion bounded by the 8 s deadline. Add the E2E job to `ci.yml` and to the Fast gate's `needs`, and upload the report here for 05-11. | **Workflow PR: recorded owner approval before merge.** D-16's standing approval covers Phase 04 only ([decisions.md:138](../../../planning/decisions.md#L138)). Evidence: a real run, then the 05-9 spinner demo failing this step. Risk: serving the exported site, hydration timing, E2E flake. |
| 05-5 | 05-2 | `pnpm a11y` runs axe over every story; `pnpm a11y:app` runs axe over the six exported list pages and checks label-in-name; both run in the existing non-required job ([ci.yml:82-115](../../../.github/workflows/ci.yml#L82)); story-render detection refuses empty stories ([story-render.mjs](../../../tools/a11y-check/story-render.mjs)). | Extend the app gate to the root page and one detail page per locale; write the zero-critical policy (the current serious-or-critical bar is kept); make the job required is an owner branch-protection action. No new job. | No workflow edit; owner action to require ([decisions.md:133](../../../planning/decisions.md#L133)). Evidence: a planted unlabeled button or contrast failure fails with rule and page. Risk: duplicate axe runs with the Storybook addon; keep the busy-retry helper. |
| 05-6 | 05-2 | `pnpm visual` and `pnpm visual:update`, the pinned Playwright image, 91 committed story baselines, the non-required CI job with diff upload, and the threshold/update policy in the README ([scripts/visual.sh:1-30](../../../scripts/visual.sh#L1), [visual README:38-46](../../../tools/visual-check/README.md#L38)). | Capture the key pages (root, list, detail) in the same Chromium suite; extend `scripts/visual.sh` to export and serve the app; link the policy from `docs/quality/`. Required status is an owner action. | No workflow edit; the job already calls `scripts/visual.sh` ([ci.yml:122-140](../../../.github/workflows/ci.yml#L122)). Evidence: a padding change fails, `visual:update` is the only writer, baseline images get owner review. Risk: font/anti-aliasing noise and a longer run against the 30-minute job timeout. |
| 05-7 | Phase 04 | **Split (recorded in 05-7a/05-7b below).**  trufflehog on staged files and full history ([.pre-commit-config.yaml:9-20](../../../.pre-commit-config.yaml#L9), [ci.yml:16-27](../../../.github/workflows/ci.yml#L16)); `pnpm bundle:scan` inside the Fast-gate workspace job ([ci.yml:61-70](../../../.github/workflows/ci.yml#L61), [tools/bundle-scan](../../../tools/bundle-scan)); `pnpm audit --prod --audit-level high` and `pnpm deps:check`; CodeQL for `actions` and `javascript-typescript`; the i18n completeness check. | gitleaks CI job running the MIT binary pinned by checksum with `--redact`; a dependency-review job that always runs and decides inside itself (event and changed-file check, success as “not applicable” on push or no manifest/lockfile change, action only when applicable, `fail-on-severity: high`, no `warn-only`); both jobs added to the Fast gate's `needs` ([ci.yml:177](../../../.github/workflows/ci.yml#L177)), where the all-success rule ([ci.yml:186](../../../.github/workflows/ci.yml#L186)) makes them required, never advisory; no-credential-prompt check over exported public pages; ESLint rule for hardcoded user-facing strings. Document the existing bundle scan as a standing rule, not a new job. | **Workflow PR: recorded owner approval before merge.** No job-level path filter or `continue-on-error`: a skipped job is not `success` and would fail the gate, so applicability lives in the first step. The binary avoids gitleaks-action, which needs a free `GITLEAKS_LICENSE` for organization-owned repos and is not MIT since v2 ([action README](https://github.com/gitleaks/gitleaks-action#license-change)); the binary is MIT ([gitleaks](https://github.com/gitleaks/gitleaks)). Dependency review is free on public repositories and needs the dependency graph, on by default there (inferred; verify in Settings > Advanced Security) ([GitHub docs](https://docs.github.com/en/code-security/supply-chain-security/understanding-your-software-supply-chain/about-dependency-review)). Evidence: a canary fails gitleaks and the bundle scan, each naming the file and never the value; a planted literal fails lint; a vulnerable dependency fails review; a PR without lockfile changes still shows the job green. Risk: duplicate scanner noise; lockfile API dependence; the public-repo condition ([phase-05.md:72,126](../../../planning/src/phases/phase-05.md#L72)). |
| 05-8 | 04b or explicit deferral | `docs/pipeline/simulators.md` records the options, the $0 conclusion and the first S12 samples; `native-builds.yml` is weekly/manual and fails closed without `EXPO_TOKEN` ([simulators.md:3-7](../../pipeline/simulators.md#L3), [native-builds.yml:108-111](../../../.github/workflows/native-builds.yml#L108)). | The route B prototype. `.maestro/smoke.yaml` checks three things over the synthetic fixtures: the app opens, the destination renders, a place detail opens. `scripts/native-e2e/run-flows.sh` validates `REPEAT` (canonical decimal 1..20) and `APP_ID`, clears the app state and waits for the process to exit before each iteration (preparation failures are recorded as 90/91 and skip Maestro), and records per-iteration results. `.github/workflows/native-e2e.yml` builds the APK on the runner with `expo prebuild` and Gradle, runs the flow on an API 34 emulator, triggers only on manual dispatch and a weekly batch of 20, and is not a required check. S13 on Android: 2/20 failed before the launch fix, 0/20 after ([evidence](../../evidence/2026-12/p05-8-emulator-proto/README.md)). | **Workflow PR.** Governance: the owner approved route B ([PR #52](https://github.com/luandro/guia-la/pull/52#issuecomment-7819061989)) and the S13 threshold of at most 1 failure in 20 ([PR #129](https://github.com/luandro/guia-la/pull/129#issuecomment-7837070136)), recorded in [budgets.md](../../quality/budgets.md#native-e2e). Evidence: the two S13 measurements and the red/green runs in `tools/native-e2e`. Risk: emulator flake, and the weekly batch is estimated at 18 to 31 runner minutes ($0 while the repository is public). The task 8 acceptance item stays unchecked ([phase-05.md:73,81,209](../../../planning/src/phases/phase-05.md#L73)). |
| 05-9 | 05-4, 05-7 | Earlier deliberate-failure demos exist: the S1 export/OG demo (02-11a), the planted a11y violation, and the bundle canary CI run 46720870537 ([phase-04 plan.md:70-84](../phase-04-ci/plan.md#L70)). None of the four Phase 05 demonstrations is archived in `docs/quality/`. | Four demonstrations with the exact failing step and output, then the green run after revert: broken error state → E2E; type error → `pnpm typecheck`; canary → gitleaks and `pnpm bundle:scan`; OG/hreflang regression → `pnpm s1` against the static export (no preview exists). Add the TDD pair (one behavior, one bug fix) and archive in `docs/quality/red-green-demo.md` and the PR body. | No workflow; throwaway branch, human reviews the evidence. Evidence: failing and passing excerpts, secrets redacted. Risk: failing the wrong step is itself a defect; evidence leaks a canary value ([phase-05.md:74,82,191-193](../../../planning/src/phases/phase-05.md#L74)). |
| 05-10 | 05-9 | `review.md` §5 defines the gate table, the under-10-minute target and the quarantine line; `SPEC.md` repeats both; `docs/pipeline/budget.md` holds the spend ceiling and actuals; `docs/pipeline/retention.md` holds artifact retention ([review.md:90-101](../../../planning/review.md#L90), [SPEC.md:126-131](../../../SPEC.md#L126)). `docs/quality/` does not exist. | `docs/quality/budgets.md`: gate composition, the fast-gate time measured from the last 20 CI runs at $0 (p50/p95 from `gh run list`), and trap-class coverage instead of a percentage. `docs/quality/flaky-protocol.md`: quarantine label, linked issue, 7-day expiry that fails the run, and that every skip, delete or quarantine needs a recorded owner yes ([APPROVAL-LIST.md:21](../../security/APPROVAL-LIST.md#L21)). Real-device smoke list for RC. | No workflow; owner approval recorded on the PR, since the protocol binds future agents ([phase-05.md:20,75,233](../../../planning/src/phases/phase-05.md#L75)). Evidence: approval plus the expiry check's own test. Risk: a protocol with no enforcement; the expiry must be scripted, not prose. |
| 05-11 | 05-4 | The visual job uploads diff images on failure and `docs/pipeline/retention.md` records that artifact; native evidence has its own artifact. No test report reporter or upload exists; Playwright uses the `list` reporter ([ci.yml:133-140](../../../.github/workflows/ci.yml#L133), [playwright.visual.config.ts:20](../../../playwright.visual.config.ts#L20)). | Vitest and Playwright HTML reports, a SHA-named artifact, a job-summary link, and a link line in `.github/PULL_REQUEST_TEMPLATE.md` so every PR carries the report; the demo PR is evidence, not the mechanism. Add a retention row. Pending traps render as “pending — Phase 08”; quarantined tests show label, issue and expiry. Add the preview URL only when 04-2/04-3 land; until then the PR body links the report alone. | Workflow edits are folded into 05-4's single workflow PR, so one owner approval covers both; splitting them adds a second approval. Evidence: the job summary on a real run, and the template line filled on the next PR. Risk: artifact size/retention; fork PR artifact permissions ([phase-05.md:76,152,172](../../../planning/src/phases/phase-05.md#L76)). |

## Implementation notes (05-9)

`docs/quality/red-green-demo.md` archives all four local demonstrations, the local gitleaks preview, the CI gitleaks demo (throwaway draft PR #121, red then green; a revert commit stays red because the scan reads every commit of the range, so green needed the canary commit removed) and the TDD pair, taken from merged PRs: #112 (behavior change, e2e) and #53 (bug fix, unit). Both were reproduced red and green locally at the test and fix commits.

## Implementation notes (05-1)

Four deliberate divergences from the 05-1 row, all smaller than planned:

- **No `@testing-library/react`.** `renderWithTheme` is `react-dom/client` plus
  React's own `act`, which covers render, rerender and unmount without a new
  library. Only `happy-dom` 21.0.4 was added at the root. `render.test.tsx` and
  `consumer.test.ts` opt into it with `// @vitest-environment happy-dom`; the
  other helpers stay in the Node environment.
- **One workspace Vitest alias.** The packages project (and the whole config)
  resolves `react-native` to `react-native-web`, because Vitest cannot parse
  react-native's Flow sources. This replaces the per-file
  `vi.mock("react-native")` pattern for new suites (older suites keep theirs
  and still pass) and lets the `/render` subpath exercise the real provider.
  The alias only intercepts modules Vite itself transforms: a `node_modules`
  dependency that does `require("react-native")` is resolved by Node and still
  gets the real package. No dependency is known to do that today, but a future
  native-only dependency will need its own alias or mock rather than assuming
  this one covers it.
- **Host TZ pinned to UTC, not Belem.** `vitest.setup.ts` sets `TZ=UTC`, the
  zone of CI and of the server that runs schedule and tide math (SPEC.md §9).
  A Belem host would hide code that wrongly reads the host's local date, the
  legacy #62 rollover class. Belem time comes only from the explicit helpers.
  The flip side is that app code calling a local `Date` method is exercised in
  a UTC process, never in the device's Belem zone; a test that needs the
  device-zone behaviour must pass a zone explicitly. 05-2 or 05-4 should
  consider an extra app-project run with `TZ=America/Belem` so the local-date
  path runs under the device zone too.
- **Subpath entry points, not one barrel.** The root exports only the
  runner-agnostic helpers (`network`, `fixtures`, `belem`); `clock` (Vitest
  fake timers) and `render` (react-dom plus `@guia-la/ui`) are separate
  subpaths, so importing `networkFail` cannot evaluate either stack. This is
  runtime-evaluation isolation, not installation: `@guia-la/ui` is a hard
  dependency of the package, and `vitest`, `react`, `react-dom`, `react-native`
  and `react-native-web` are optional peers — a consumer that only imports a
  runner-agnostic subpath never loads them. A consumer test imports the package
  by name under throwing `vi.doMock` guards, so a barrel regression fails it.

## Implementation notes (05-5)

The gate extension needed one shared-tool change the row did not name:

- **Extensionless detail URLs.** The exported detail page is
  `<locale>/places/<slug>.html`, but loading that file directly makes the
  router render its not-found page (the app route is `/<slug>`). Static
  hosting serves `/<slug>` from the file, so `tools/story-server` now falls
  back to `<path>.html` when no file exists and the last path segment has no
  extension; `story-server.test.ts` covers the hit and a 404. The gate
  requests the public URL and keeps the exported file for the preflight, so a
  missing page still fails before the browser starts. The visual gate shares
  the server; its paths all carry extensions, so its behaviour is unchanged.
- **Deterministic detail page.** One detail per locale is the first exported
  slug in sort order, pinned by `app-a11y-rules.test.ts`; the page set is
  root + 6 lists + 6 details = 13. `missingLocalePages` became
  `planAppPages`, so planning and preflight share one list.
- **One axe run per page.** The gate still performs exactly one axe pass per
  page; the label-in-name and list/export checks reuse the loaded page. The
  Storybook addon's busy-retry helper is untouched and remains used only by
  `pnpm a11y`.

## Implementation notes (05-6)

Three choices the 05-6 row leaves open:

- **English pages only (accepted gap).** The story set renders `en`,
  `pt-BR` and `de` primitives with story fixture copy, not the routed pages, so
  `es`, `fr` and `nl` page text and date formats are not captured here.
  Adding a locale is one entry in `tools/visual-check/page-targets.mjs`.
- **Extensionless route fallback.** The page captures need
  `/en/places/<slug>` served from its exported `<slug>.html`; 05-5 (#50)
  already added that fallback to `tools/story-server` with containment
  checks, so this PR reuses it and does not change the server.
- **Shared capture helper.** Scrollbar hiding, font/image settling and the
  mouse park moved to `tools/visual-check/capture.mjs` so stories and pages
  capture under identical conditions. Rendering is unchanged; the story
  baselines are untouched.

The page baselines sit under `__screenshots__/pages/`, so the existing story
orphan check keeps its meaning and this PR's git diff adds only new PNGs.

## 05-7 split

05-7 is delivered in two PRs so the non-workflow half does not wait for the
owner approval that the workflow edit needs:

- **05-7a (no workflow, this PR):** the ESLint rule `i18n/no-user-facing-literal`
  (`tools/eslint-rules/`, wired into `eslint.config.js` for `apps/app/src`
  and `packages/ui/src`, enforced by `pnpm lint`) and the no-credential-prompt
  check over exported pages (`tools/no-credential-check/`, `pnpm credentials:check`,
  documented in [security-gates.md](../../quality/security-gates.md)). The
  `d14-hardcoded-string` trap is active.
- **05-7b (workflow PR, owner approval):** the gitleaks and dependency-review
  jobs, both added to the Fast gate's `needs`. The CI step for the credential
  check landed with the owner-approved CI gate changes: it runs
  `pnpm credentials:check` after the S1 export in the workspace job
  (`pnpm export:web && pnpm credentials:check` remains the manual form).

## Order and workflow batching

Recommended order: **05-1 and 05-7 first**, because they unblock the most
([phase-05.md:243](../../../planning/src/phases/phase-05.md#L243)); then 05-2,
05-3, 05-4 (with 05-11's upload), 05-5, 05-6, 05-8, 05-9, 05-10, 05-11.
05-7 depends only on Phase 04 and can run in parallel with 05-1. 05-5 and
05-6 depend on 05-2; 05-9 needs 05-4 and 05-7; 05-10 needs 05-9.

Only **two PRs touch `.github/workflows/`**: 05-7 (gitleaks, dependency
review and both names in the Fast gate's `needs`) and 05-4 (E2E job,
Fast-gate `needs`, report upload). 05-11 edits the PR template, not a
workflow. 05-5 and 05-6 already have jobs; extending their scripts needs no
workflow edit, and making them required is branch protection, an owner
action. 05-8 is a deferral, and 05-9/05-10 are docs. Each workflow PR needs a
recorded owner approval before merge; D-16's standing approval does not
extend to Phase 05
([APPROVAL-LIST.md:18](../../security/APPROVAL-LIST.md#L18),
[decisions.md:138](../../../planning/decisions.md#L138)).

## Implementation notes (05-7b)

- The workflow half of 05-7 landed as `gitleaks` and `dependency-review` jobs in `ci.yml`; see [security-gates.md](../../quality/security-gates.md). The applicability decision lives in `scripts/ci/dependency-review-applies.sh` so it is testable.
- Divergence: gitleaks full-history scan found one false positive (a runtime-assembled fixture in `tools/bundle-scan/bundle-rules.test.ts`); it is allowlisted by fingerprint in `.gitleaksignore`.
- `pnpm credentials:check` landed in PR #53 and runs in the CI `workspace` job after the export (wired with the owner-approved CI gate changes), so nothing is deferred here.

## Fixture scope (05-3)

`spec.md:52` names `{cotijuba,serra}` as the destinations that gain boat and
tide fixtures. The implementation ships them for Cotijuba only, because Serra
has no water journey in its fixture set or in Phase 08's scope: a
`serra/boats.json` would be invented data with no consumer. `loadBoats` and
`loadTides` therefore accept `cotijuba` and return a loud `Result` error for
`serra` instead of an empty list
([loader.ts:63-68](../../../packages/fixtures/src/loader.ts#L63)); the negative
case is asserted in `packages/fixtures/src/schedule.test.ts`. If Phase 08 adds
a Serra water journey, add the fixtures and the loader entry then; the schemas
and trap shapes do not change. The `docs/quality/traps.md` fixture table names
Cotijuba only for the same reason.

## Pending trap mechanism (05-3)

`legacy-62-tide-rollover` and `legacy-64-boat-validity` cannot assert behavior
before Phase 08 ships the pure function. The trap index pins the contract:

| Trap | Module | Export |
| --- | --- | --- |
| `legacy-62-tide-rollover` | `packages/core/src/tides.ts` | `resolveTideDay` |
| `legacy-64-boat-validity` | `packages/core/src/transport.ts` | `nextDeparture` |

Both are exported by `@guia-la/core`, implemented server-side
([SPEC.md:100](../../../SPEC.md#L100)) and consumed by the widget through the
API. Phase 08 must implement those paths and its plan must import them;
otherwise the guard would probe a module nobody creates and stay green
forever.

Each trap ships two entries:

1. `it.todo("legacy-62-tide-rollover — activate when the Phase 08 tide function exists")`.
   The report shows it as **pending**, never as passed.
2. A real test, `legacy-62-tide-rollover: Phase 08 contract is still absent`,
   that dynamically imports the pinned module and asserts the pinned export
   is missing (only a module-not-found error counts as absent; any other import error is re-thrown, so a module that exists but fails to load turns the guard red). Today it passes. When
   Phase 08 adds the export, the probe resolves and this test fails with
   “Phase 08 contract exists — activate legacy-62-tide-rollover”. CI goes red
   at the exact moment the behavior appears.

05-3 proves the probe is wired: it adds a temporary stub exporting exactly
`resolveTideDay` (and `nextDeparture`) from the pinned path, runs the guard,
quotes the red failure, then deletes the stub and quotes green. A guard
against any other name or path would not fire in that run.

This is not a skip. Nothing is silenced: the guard actively asserts absence
and fails loudly on arrival, while `it.todo` declares unstarted work rather
than a passing test. The phase forbids `todo`-ing a **failing** test, not
declaring an unstarted one ([phase-05.md:57,119](../../../planning/src/phases/phase-05.md#L57)).
The same shape covers `legacy-64`. The report (05-11) must render both entries
as pending.

## Native E2E prototype (05-8)

Task 8 was deferred under phase note 2
([phase-05.md:81](../../../planning/src/phases/phase-05.md#L81)) until the owner
chose a route. On 2026-12-17 the owner authorised the $0 route B prototype
([PR #52](https://github.com/luandro/guia-la/pull/52#issuecomment-7819061989)):
"build on the GitHub runner, Android emulator, one Maestro flow run 20 times.
It stays non-required on pull requests. No paid plan."

PR 05-8 lands that prototype and the S13 measurement:

- `.maestro/smoke.yaml`: one flow, three checkpoints (the app opens, the
  destination renders, a place detail opens) over the synthetic fixtures.
  `tools/native-e2e/flow.test.ts` derives its strings from `en.json` and the
  Cotijuba fixtures.
- `.github/workflows/native-e2e.yml`: `expo prebuild` plus a Gradle release
  build on `ubuntu-latest`, with no EAS and no secrets. Then an API 34
  emulator, the flow run `repeat` times through
  `scripts/native-e2e/run-flows.sh`, and SHA-named artifacts. Triggers are
  `workflow_dispatch` and a weekly schedule only (D-16, review §8.4). It is
  not a required check. `tools/native-e2e/workflow.test.ts` pins these
  properties.
- S13 on Android, first measurement: 18 of 20 iterations passed. Both
  stopped at the first checkpoint, and the one with logs was a Maestro launch
  race: `launchApp` with `clearState` killed the just-started process. The
  other has no captured cause (unclassified).
- Launch fix: `run-flows.sh` now clears state with `pm clear` before each
  iteration and waits for the process to exit. `launchApp` runs without
  `clearState` or `stopApp`. Second measurement: 20 of 20 passed
  ([evidence](../../evidence/2026-12/p05-8-emulator-proto/README.md)).

Why a release build instead of a debug one: a debug APK loads JavaScript from
Metro, and `expo-dev-client` would open its launcher instead of the app. The
release variant embeds the bundle and is signed with the template's debug
keystore.

Still deferred: iOS, because the approval covers the Android emulator only.
The owner set the S13 threshold on 2026-12-18 (at most 1 failure in 20 after
the fix); the flow is still not a gate ([budgets.md](../../quality/budgets.md#native-e2e)). The task 8
acceptance item stays unchecked until then.

## 05-4 notes: what the E2E cannot test yet

The app makes no data request: fixtures are bundled and seed the journey
state synchronously ([use-destination.ts](../../../apps/app/src/hooks/use-destination.ts)),
so a "backend down" or "hanging load" has nothing to act on. The E2E therefore
splits honestly ([backend-down.spec.ts](../../../apps/app/e2e/backend-down.spec.ts)):

- "server-rendered list without JS assets": every non-document request fails
  or hangs through `networkFail`; proves the exported HTML is useful alone
  (5 s budget). It makes no claim about the 8 s deadline.
- "hydrated": the JavaScript loads, then the network goes offline; the list
  stays, the offline hint shows, and after `LOAD_DEADLINE_MS` plus margin no
  spinner or error view appears. It does not detect an uncleared deadline
  timer (the reducer drops a late `deadlineExceeded` once loaded); timer
  clearing is covered by `apps/app/src/hooks/use-destination.test.ts`.

**Pending trap (not a skip):** a load that really hangs and ends in the
timeout error view at 8 s, end to end in the browser. It needs a
network-backed source, which Phase 07 adds. Until then only the fake-timer
trap [legacy-60-spinner.test.ts](../../../packages/testing/regressions/legacy-60-spinner.test.ts)
covers that path. When Phase 07 lands, add the hydrated hang test here and
remove this note.

## Preview-blocked adaptations (05-9, 05-11)

Phase 04's preview tasks (04-2..04-4) need a Cloudflare token that does not
exist, so no preview URL is available
([credentials.md:17](../../pipeline/credentials.md#L17)). Task 9 therefore
demonstrates the stale-markup class with `pnpm s1`, which asserts title, OG
and hreflang in the static export's raw HTML
([s1-assert.sh:1-20](../../../scripts/s1-assert.sh#L1)); the “stale preview”
label in the phase text maps to a stale **export**, and the evidence says so.
Task 11 writes the report link into the job summary and adds the PR-template
line, so every PR carries it; the preview URL joins the comment when 04-2/04-3
land. The manual keyboard pass on the preview
([phase-05.md:153](../../../planning/src/phases/phase-05.md#L153)) is deferred
with the same blocker and moves to the first preview deploy, as does the
“alongside the preview URL” clause
([phase-05.md:210](../../../planning/src/phases/phase-05.md#L210)). Neither
adaptation weakens the gate: OG/hreflang is the same assertion a preview would
show.

## Timezone and determinism

All clock-sensitive tests use `belemInstant`, which pins
`America/Belem` (UTC-3, no DST) explicitly; no test reads the host clock or
`Date.now()` without a fake timer
([phase-05.md:101](../../../planning/src/phases/phase-05.md#L101)). The
year-boundary fixture and the 21:30 local case are the two required edges
([SPEC.md:101](../../../SPEC.md#L101)). `belemInstant` supports only
1990-2999: Belem's last offset change was the end of DST in 1989, so from 1990
the zone is a constant -03:00 and every accepted wall time maps to one
instant; earlier years contain transitions that made some wall times ambiguous
or nonexistent, which this helper refuses to guess. It also rejects a wall
time an offset transition skipped instead of returning the neighbouring hour,
and a round-trip through the zone formatter stays as a safety net if the rules
change. The E2E config pins
`timezoneId: "America/Belem"` and a Belém-compatible locale. The visual suite
is not the model: it pins `UTC`/`en-US`
([playwright.visual.config.ts:29-30](../../../playwright.visual.config.ts#L29)),
which is harmless for pixels and wrong for clock assertions.

## Tests that prove it

- `pnpm test`: helper tests, the state matrix, active traps, pending guards,
  and the gate-contract tests for i18n and the hardcoded-string rule.
- `pnpm test:e2e`: Chromium journeys, JS-disabled raw HTML, backend-down and
  hanging-load budgets (script name added with the config).
- `pnpm a11y` and `pnpm a11y:app`: stories and key pages, serious/critical
  only.
- `pnpm visual`: stories and key pages against committed baselines.
- `pnpm typecheck`, `pnpm lint`, `pnpm i18n:check`, `pnpm bundle:scan`:
  unchanged roles, now with their own traps.
- The four red/green runs and the TDD pair are the acceptance evidence; a
  planning document may not claim a pass without them
  ([PR-EVIDENCE.md:7-16](../evidence/PR-EVIDENCE.md#L7)).

## Risks and owner actions

The riskiest step is 05-9: a demonstration that fails the *wrong* step is a
defect, not evidence. Run each demo on a throwaway branch, capture the step
name and exit code, revert, then capture green. The second risk is flakiness
in 05-4/05-6; the mitigation is the quarantine protocol approved in 05-10,
not a retry count.

Owner actions, each at the point a PR needs it: approve the two workflow PRs
(05-7, 05-4); approve the budgets and flaky protocol (05-10), which includes
a recorded yes on every skip, delete or quarantine; approve the real-device
smoke list and pick the S13 prototype-or-defer route (05-8); make the a11y
and visual jobs required checks if desired — the new security jobs are
already required through the Fast gate's `needs`. D-13b was approved on
2026-12-08, so the no-login check serves it with D-13a
([decisions.md:117-121](../../../planning/decisions.md#L117)). No paid tool,
account or plan is activated.

## Rejected options

- Porting legacy test code or data: tests are scenarios, fixtures are
  synthetic (R15, D-11)
  ([phase-05.md:47,102](../../../planning/src/phases/phase-05.md#L47)).
- Implementing tide/boat logic here to make the traps “green”: it belongs to
  Phase 08 and would hide the pending state
  ([phase-08.md:67](../../../planning/src/phases/phase-08.md#L67)).
- A live preview for task 9 while 04-2 is blocked: the static export already
  proves the OG/hreflang failure class.
- Per-PR Maestro or native builds, paid simulators, and coverage-percentage
  gates ([phase-05.md:119-124](../../../planning/src/phases/phase-05.md#L119)).
- Making every new job required in the same PR: branch protection is an owner
  action, not a workflow edit ([decisions.md:133](../../../planning/decisions.md#L133)).

## Implementation notes (05-10)

- **Expiry runs in `pnpm check`, not a new `check.sh` line.** `check.sh` runs
  `pnpm check` when dependencies are installed, and CI's workspace job runs the
  same script, so `quarantine:check` joins that chain: one place, same gate.
- **Marker adds `since`.** `// quarantine: #<issue> since <date> until <date>`;
  the 7-day cap is enforced as `until - since + 1` in calendar days (both
  dates count), since the tool cannot see git history. It cannot verify the issue or the owner yes; review does.
- **`it.todo` is not a skip**: no marker needed (pending Phase 08 traps).
  `.only` always fails.
- **Measured at $0, no workflow edit.** `pnpm ci:fast-gate-stats` reads
  `gh run list`/`gh run view`; budgets.md quotes the 2026-12-17 numbers.
- **Needs a recorded owner approval before merge** (the protocol binds agents).

## CI quarantine report follow-up

The quarantine scanner exports its valid, used source markers as JSON for the
Vitest report. The report matches source records by file and literal title,
while retaining support for the existing name-based JSON records. The report
step tolerates scanner findings; the separate quarantine gate remains authoritative.
