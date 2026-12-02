# Spec: Phase 05 tests, regression traps and security guardrails

- **Intent:** [intent.md](intent.md)
- **Scope:** tasks 1–11. Each requirement is observable; proposed paths may
  change with the implementation
  ([phase-05.md:64-76](../../../planning/src/phases/phase-05.md#L64),
  [phase-05.md:133-145](../../../planning/src/phases/phase-05.md#L133)).

## Requirements

1. **Shared helpers.** `packages/testing` exports `renderWithTheme` (real
   `ThemeProvider` through react-native-web), `loadFixture` (validated
   `@guia-la/fixtures`, never raw JSON), `belemInstant`/`belemDateKey`
   (explicit `America/Belem`) and `networkFail` (`down`, `slow`, `hang`). It
   joins `pnpm test` and `pnpm typecheck`, and the packages Vitest project
   also discovers `.tsx`. No suite uses a real network or the host timezone
   ([phase-05.md:66,100-101](../../../planning/src/phases/phase-05.md#L66)).

2. **State matrix.** Component suites assert each state's output: loading,
   empty, error (`timeout` and `load`), offline hint, loaded, and that retry
   issues a new attempt and returns to loading. No state stays a spinner past
   the deadline ([journey.ts:1-70](../../../apps/app/src/state/journey.ts#L1),
   [phase-05.md:67](../../../planning/src/phases/phase-05.md#L67)).

3. **Traps and fixtures.** `packages/testing/regressions/` holds the six
   starter traps with their bug-shape fixtures; none asserts a mocked
   success. `legacy-60-spinner` and `legacy-66-offline-nav` are active and
   assert honest behavior. `d14-missing-translation-key` runs the real check
   against a catalog with one key removed and asserts failure naming locale
   and key. `d14-hardcoded-string` proves the lint rule rejects a literal
   outside i18n. `legacy-62-tide-rollover` and `legacy-64-boat-validity` are
   pending:
   - each ships an `it.todo` naming its activation, plus a real guard test
     that probes the expected module or export and asserts it is absent;
   - the guard passes now and fails loudly when Phase 08 adds the API,
     forcing activation; the report shows both entries as pending, never as
     passed. This is not a skip: nothing is silenced
     ([phase-05.md:57,68,80,106-115](../../../planning/src/phases/phase-05.md#L57)).

   `packages/fixtures/{cotijuba,serra}/` gains synthetic boat schedules
   (weekday masks, validity windows) and tide series crossing a year
   boundary, validated by a `@guia-la/core` schema. Zero legacy personal data
   or media; the existing 7 Cotijuba and 5 Serra places stay valid; 21:30
   local on 31 December resolves to that local day
   ([phase-05.md:41,102,136](../../../planning/src/phases/phase-05.md#L41)).

4. **Web E2E.** Chromium covers the home picker, the Places list and a place
   detail on fixtures, with no third-party request. A JavaScript-disabled
   context keeps the Phase 02 assertion: title, `og:title`,
   `og:description`, `og:locale` and six `hreflang` links in raw HTML. The
   backend-down journey shows a visible error and retry within 5 s; the
   hanging-load journey turns the 8 s deadline into the error state
   ([phase-05.md:69](../../../planning/src/phases/phase-05.md#L69),
   [s1-assert.sh:1-20](../../../scripts/s1-assert.sh#L1)).

5. **Accessibility.** axe covers the story set and the key exported pages:
   root, every locale's list and one detail page per locale. Zero critical
   violations; the current serious-or-critical bar is kept. A failure names
   rule and page or story. Required status is an owner action
   ([phase-05.md:70,139](../../../planning/src/phases/phase-05.md#L70),
   [ci.yml:76-115](../../../.github/workflows/ci.yml#L76)).

6. **Visual regression.** Chromium captures the story set and key pages
   against committed baselines in the pinned image. Compare never writes;
   `pnpm visual:update` is the only writer and its diff needs owner review.
   Thresholds stay `threshold: 0.2`, `maxDiffPixels: 0` unless repeat-run
   evidence justifies a change
   ([playwright.visual.config.ts:29-37](../../../playwright.visual.config.ts#L29),
   [visual README:38-46](../../../tools/visual-check/README.md#L38)).

7. **Security gates fail, never warn.** gitleaks (CI, redacted) names file,
   rule and line; trufflehog keeps staged and full-history roles;
   `pnpm bundle:scan` stays in the Fast gate; dependency review runs on
   manifest or lockfile changes and fails on a vulnerable addition; a public
   page check rejects any login or credential field; an ESLint rule rejects
   user-facing literals outside i18n. Fixture tokens are assembled from
   fragments ([phase-05.md:72,126](../../../planning/src/phases/phase-05.md#L72),
   [bundle-rules.test.ts:26-38](../../../tools/bundle-scan/bundle-rules.test.ts#L26)).

8. **Native E2E.** Either `.maestro/` flows run only nightly/RC with S12/S13
   placement data, or the gate records a deferral with the blocking reason.
   A deferral reads “native E2E pending — S13/budget/credentials”, never a
   pass ([phase-05.md:73,81](../../../planning/src/phases/phase-05.md#L73),
   [simulators.md:32-37](../../pipeline/simulators.md#L32)).

9. **Red/green proof.** Four planted failures each fail the correct step and
   pass after revert, with output quoted: broken error state → E2E; type
   error → `pnpm typecheck`; canary → gitleaks and `pnpm bundle:scan`;
   OG/hreflang regression → `pnpm s1` on the static export (no preview).
   Also show one behavior change and one bug fix with a failing test
   committed first and untouched by the fix
   ([phase-05.md:74,82,191-193](../../../planning/src/phases/phase-05.md#L74),
   [decisions.md:125](../../../planning/decisions.md#L125)).

10. **Budgets, protocol and report.** `docs/quality/budgets.md` records the
    gate composition, the under-10-minute target with a measured run or an
    explicit unmeasured marker, and trap-class coverage, not a percentage.
    `docs/quality/flaky-protocol.md` defines the quarantine label, linked
    issue, a 7-day expiry that fails the run, and owner-only skip/delete.
    Both are approved. CI uploads a SHA-named HTML report; a real PR links
    it; pending traps read “pending — Phase 08”; quarantined tests show
    label, issue and expiry; the preview URL joins only when 04-2/04-3 land
    ([phase-05.md:75-76,152,172,204-208](../../../planning/src/phases/phase-05.md#L75),
    [review.md:101](../../../planning/review.md#L101)).

## Cross-cutting rules

- Every gate names the failure class it catches; a gate that never fires is
  fixed or removed ([decisions.md:124](../../../planning/decisions.md#L124)).
- Fixtures are synthetic and versioned; legacy data, media and
  Supabase-coupled test code stay out (R15, D-11)
  ([phase-05.md:47,102](../../../planning/src/phases/phase-05.md#L47)).
- No test depends on wall time, the host timezone or a live API. No secret,
  personal datum or token-shaped fixture value enters logs or evidence
  ([APPROVAL-LIST.md:29-36](../../security/APPROVAL-LIST.md#L29)).

## Acceptance

The phase checklist ([phase-05.md:199-213](../../../planning/src/phases/phase-05.md#L199))
is the gate: four demonstrations archived, the TDD pair shown, both i18n
classes trapped, the fast gate inside its budget, the backend-down journey
passing, deterministic timezone traps, clean fixtures, an approved quarantine
protocol, native E2E wired or deferred, the report linked, pending traps shown
as pending, and the budgets approved. A claim without a run or an explicit
blocker is not evidence ([PR-EVIDENCE.md:7-16](../evidence/PR-EVIDENCE.md#L7)).

## Contradictions to resolve

- The prerequisite says preview deploys work
  ([phase-05.md:18](../../../planning/src/phases/phase-05.md#L18)), but the
  Cloudflare and Expo tokens are not created
  ([credentials.md:16-17,38](../../pipeline/credentials.md#L16)). This plan
  uses `pnpm s1`, links the report without a preview URL, and records the
  native deferral.
- D-13b is `proposed` ([decisions.md:108-110](../../../planning/decisions.md#L108)).
  The no-login check also serves approved D-13a
  ([SPEC.md:27](../../../SPEC.md#L27)); the owner should confirm the wider
  claim.
- The 5 s time-to-useful pattern and the 8 s deadline measure different
  cases: a failing load renders the error at once; a hanging load is bounded
  by the deadline. The E2E budget states which one it asserts.

## Non-goals

- Tide or boat logic, service-worker caching and offline semantics (Phase 08,
  D-10).
- Preview deploys, EAS builds, Maestro on Expo Workflows or any paid tool
  ([decisions.md:130-137](../../../planning/decisions.md#L130)).
- Coverage percentages, mock-implementation snapshots or per-PR native jobs
  ([phase-05.md:120-124](../../../planning/src/phases/phase-05.md#L120)).
