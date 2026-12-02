# Quality budgets

Phase 05. Sections land with their own PRs: 05-8 records the native E2E
deferral below; 05-10 adds the fast-gate composition, the under-10-minute
time budget and trap-class coverage
([phase-05.md:75](../../planning/src/phases/phase-05.md#L75)). The quarantine
rules are in [flaky-protocol.md](flaky-protocol.md).

## Fast gate composition

The required check is the `Fast gate` job in
[ci.yml](../../.github/workflows/ci.yml). It fails unless every job in its
`needs` succeeded, so a skipped or cancelled job cannot pass:

| Job (id) | What it gates |
| --- | --- |
| `secrets` | trufflehog secret scan |
| `docs` | `./scripts/check.sh`, generated HTML committed |
| `workspace` | hook regression tests; format, lint, typecheck, i18n, brand colours, quarantine expiry, tests; S1 export plus bundle scan; Expo pins; dependency audit |
| `codeql` | CodeQL for `actions` and `javascript-typescript` (two matrix legs) |

The a11y and visual jobs are not in `needs` and are not required. The table
is kept by hand. `tools/quality-budgets/stats.test.ts` only fails if the job
ids and names in `stats.mjs` drift from the workflow; update this table with
any change to `needs`.

## Time budget

Target: the Fast gate finishes in under 10 minutes
([review.md:90-101](../../planning/review.md#L90)). A run over the target is a
defect in the gate, not a reason to drop a job.

Measured 2026-12-02 on the last 20 `ci.yml` runs (5 on main, 15 on pull
requests; none excluded), wall clock from the first fast job start to the Fast
gate end, on the free `ubuntu-latest` runner at $0:

| Sample | n | p50 | p95 | max |
| --- | --- | --- | --- | --- |
| all | 20 | 88 s | 96 s | 97 s |
| push to main | 5 | 83 s | 90 s | 90 s |
| pull request | 15 | 88 s | 97 s | 97 s |

p95 is about 1.6 minutes, well inside the 10-minute target. Percentiles use
nearest rank. Reproduce with `pnpm ci:fast-gate-stats 20` (needs `gh` auth);
the maths and job selection live in
[tools/quality-budgets/stats.mjs](../../tools/quality-budgets/stats.mjs). Runs
whose gate was cancelled or unfinished are excluded and counted, never read as
zero. Re-measure when a job is added to the gate.

## Trap-class coverage

Coverage is stated per failure class, not as a percentage
([phase-05.md:75](../../planning/src/phases/phase-05.md#L75)). The
authoritative list is [traps.md](traps.md); this is the summary.

| Failure class | Trap | Status |
| --- | --- | --- |
| Async view with no deadline, empty, error or retry state | `legacy-60-spinner` | active |
| Wrong tide day after 21:00 local | `legacy-62-tide-rollover` | pending, Phase 08 |
| Boat ignores weekday mask or validity window | `legacy-64-boat-validity` | pending, Phase 08 |
| `navigator.onLine` gates navigation | `legacy-66-offline-nav` | active |
| Locale catalog missing a rendered key | `d14-missing-translation-key` | active |
| Hardcoded user-facing string | `d14-hardcoded-string` | active (fixture; gate lands with 05-7) |

Two of six classes are pending and are `it.todo` plus an absence guard, not
skips ([flaky-protocol.md](flaky-protocol.md#what-counts-as-a-skip)).

## Native E2E

native E2E pending — S13/budget/credentials

No `.maestro/` flow ships in Phase 05. Task 8 is explicitly deferred under the
phase note ([phase-05.md:81](../../planning/src/phases/phase-05.md#L81)), and
the acceptance checklist item stays unchecked
([phase-05.md:209](../../planning/src/phases/phase-05.md#L209)). This is a
blocked gate, not a pass.

The blocking reasons, each verifiable in the repo:

- **No EAS build has run.** `EXPO_TOKEN` and `eas init` are owner actions and
  not created ([credentials.md:16](../pipeline/credentials.md#L16));
  `native-builds.yml` fails closed until the token exists
  ([native-builds.yml:19,107-110](../../.github/workflows/native-builds.yml#L107)).
  So S12 (build minutes per workflow) is unmeasured
  ([simulators.md:36](../pipeline/simulators.md#L36)).
- **S13 is unmeasured.** There is no Maestro flow to measure; one would be
  written here ([simulators.md:37](../pipeline/simulators.md#L37)).
- **The free plan has no Maestro jobs.** EAS Workflows on Free gives 60 CI/CD
  minutes and no Maestro jobs ([budget.md:25](../pipeline/budget.md#L25)),
  and Starter ($19/month) needs an owner decision under D-16.

## Activation routes

Either route lifts the deferral; the flow then lands as its own PR.

- **A. EAS build.** The owner creates `EXPO_TOKEN` and runs `eas init`. The
  first `native-builds.yml` run measures S12, and S13 is measured on that EAS
  build's binary: one smoke flow, about 20 runs on the emulator
  ([simulators.md:29,41-42](../pipeline/simulators.md#L29)).
- **B. $0 prototype on a runner build.** The owner authorises Option B with a
  build on the runner: `expo prebuild` plus Gradle on `ubuntu-latest`, no
  `EXPO_TOKEN` and no EAS build spent
  ([simulators.md:15,30](../pipeline/simulators.md#L30)). One flow runs
  about 20 times on the Android emulator to record S13
  ([simulators.md:41](../pipeline/simulators.md#L41)); this is the agent
  recommendation ([simulators.md:52](../pipeline/simulators.md#L52)).

## Owner approvals

- The real-device smoke list for RC: app opens, destination renders, a place
  detail opens ([phase-05.md:73](../../planning/src/phases/phase-05.md#L73)).
- The prototype-or-defer route: route A, route B, or keep the deferral.

## Activation trigger

Re-check at the first of: the first EAS build, the Phase 06 kickoff, or
2027-01-05. If neither route has run by then, the status line above is
restated as blocking and the checklist item stays unchecked; silence or the
passage of time never turns it into a pass.
