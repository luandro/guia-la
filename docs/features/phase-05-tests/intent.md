# Intent: Phase 05 tests, regression traps and security guardrails

- **Problem:** The legacy app passed green CI while broken. Its build hid 455
  `tsc` errors, its test counts were unverified in the planning pass, and the
  incidents shipped: #60 spinners,
  #62 wrongly dated tides, #64 boats ignoring validity, #65 cached
  authenticated responses, #66 `navigator.onLine` gating
  ([phase-05.md:25-32](../../../planning/src/phases/phase-05.md#L25)). The
  fast gate runs typecheck, lint, tests, the export and secret scans, but no
  trap proves it reacts to those classes
  ([ci.yml:42-75](../../../.github/workflows/ci.yml#L42)).
- **Outcome:** the gate fails on each planted failure class at the correct
  step, and saved evidence lets an agent diagnose it without a local re-run.
  The proof is four red/green demonstrations, not a coverage number
  ([phase-05.md:15-17,195-213](../../../planning/src/phases/phase-05.md#L15)).
- **Affected users and systems:** agents add and repair tests under the
  protocol; reviewers read the report and evidence; the owner approves the
  flaky protocol, the real-device list and every skip, delete or quarantine
  ([APPROVAL-LIST.md:21](../../security/APPROVAL-LIST.md#L21),
  [phase-05.md:20,151-161](../../../planning/src/phases/phase-05.md#L20)).
- **Starting point:** the bounded journey state machine with retry and an
  offline hint ([journey.ts:16-92](../../../apps/app/src/state/journey.ts#L16));
  six catalogs with a check naming locale and key
  ([i18n-check.mjs:1-12](../../../tools/i18n-check/i18n-check.mjs#L1)); the
  bundle secret scan ([ci.yml:61-70](../../../.github/workflows/ci.yml#L61));
  axe over stories and six list pages, and 91 story visual baselines, both
  non-required ([ci.yml:82-140](../../../.github/workflows/ci.yml#L82)).
  Missing: shared helpers, boat/tide fixtures, web E2E, a trap index,
  gitleaks, dependency review, the hardcoded-string rule and quality docs
  ([phase-05.md:38-45,106-115](../../../planning/src/phases/phase-05.md#L38)).
- **Constraints:** Phase 04 is partly landed. No preview deploy (no
  `CLOUDFLARE_API_TOKEN`) and no EAS build (no `EXPO_TOKEN`), so native E2E
  is deferred and tasks 9/11 use the static export and PR body instead of a
  preview ([credentials.md:16-19,38](../../pipeline/credentials.md#L16),
  [native-builds.yml:107-110](../../../.github/workflows/native-builds.yml#L107)).
  Workflow edits need recorded owner approval; D-16's standing approval is
  Phase 04 only ([APPROVAL-LIST.md:18](../../security/APPROVAL-LIST.md#L18),
  [decisions.md:138](../../../planning/decisions.md#L138)). Spend is $0: the
  gitleaks binary is MIT and runs pinned by checksum; `gitleaks-action` needs
  a free `GITLEAKS_LICENSE` for organization-owned repos and is not MIT since
  v2 ([gitleaks](https://github.com/gitleaks/gitleaks),
  [action README](https://github.com/gitleaks/gitleaks-action#license-change)).
  Dependency review is free on public repos, which need the dependency graph
  ([GitHub docs](https://docs.github.com/en/code-security/supply-chain-security/understanding-your-software-supply-chain/about-dependency-review)).
  Tide/boat functions land in Phase 08, so this phase ships fixtures and
  pending markers ([phase-05.md:57](../../../planning/src/phases/phase-05.md#L57)).
  Clock tests pin `America/Belem` (UTC-3, no DST)
  ([phase-05.md:101](../../../planning/src/phases/phase-05.md#L101)).
- **Open questions:**
  - **Owner:** approve the quality docs, the real-device smoke list, the two
    workflow PRs and any new required check
    ([phase-05.md:233](../../../planning/src/phases/phase-05.md#L233)).
  - **Owner:** confirm D-13b or keep the no-login check scoped to approved
    D-13a (resolved: the owner approved D-13b on 2026-12-08) ([decisions.md:117-121](../../../planning/decisions.md#L117)).
  - **Owner:** prototype S13 now on a GitHub Actions emulator with a $0
    runner build, which measures the flake rate without `EXPO_TOKEN`
    ([simulators.md:30,39-41,52](../../pipeline/simulators.md#L30)), or keep
    native E2E deferred to 04b/08. Either is honest; the choice is recorded.
  - **Inferred:** gitleaks is feature-complete, security patches only.
  - **To measure:** the 10-minute fast-gate target, from the duration of the
    last 20 CI runs at $0; today's timeouts are 15 minutes (workspace) and 30
    (non-required visual)
    ([review.md:95](../../../planning/review.md#L95),
    [ci.yml:45,125](../../../.github/workflows/ci.yml#L45)).
  - **Inferred:** a failing backend shows the error at once; a hanging one
    waits for the 8 s deadline, so the legacy 5 s figure covers the failing
    load ([phase-05.md:47](../../../planning/src/phases/phase-05.md#L47),
    [journey.ts:16](../../../apps/app/src/state/journey.ts#L16)).
