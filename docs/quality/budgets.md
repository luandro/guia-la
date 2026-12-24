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
| `workspace` | hook regression tests; format, lint, typecheck, i18n, brand colours, quarantine expiry, tests; S1 export plus bundle scan; credential-prompt check; D1 parity and Worker smoke on workerd (on a PR only when their path filter matches: D1 paths, the lockfile, the workspace file, `ci.yml`, `scheduled.yml`, or a `package.json` that pins a workerd runtime; always on push to main); Expo pins; dependency audit |
| `codeql` | CodeQL for `actions` and `javascript-typescript` (two matrix legs) |
| `gitleaks` | gitleaks secret scan: the PR range on pull requests, the full history on push |
| `dependency-review` | new dependencies with a high or critical advisory. Required on both events: it reports "not applicable" on pushes and on PRs with no manifest or lockfile change, and does not skip |
| `e2e` | Playwright journeys on the web export, and the test report |

The `needs` list is `[secrets, gitleaks, dependency-review, docs, workspace, codeql, e2e]`. The a11y and visual jobs are not in `needs` and are not required. The table
is kept by hand. `tools/quality-budgets/stats.test.ts` only fails if the job
ids and names in `stats.mjs` drift from the workflow; update this table with
any change to `needs`.

## Time budget

Target: the Fast gate finishes in under 10 minutes
([review.md:90-101](../../planning/review.md#L90)). A run over the target is a
defect in the gate, not a reason to drop a job.

Measured 2026-12-17 on the last 20 `ci.yml` runs (2 on main, 18 on pull
requests; none excluded), wall clock from the first fast job start to the Fast
gate end, on the free `ubuntu-latest` runner at $0:

| Sample | n | p50 | p95 | max |
| --- | --- | --- | --- | --- |
| all | 20 | 161 s | 188 s | 197 s |
| push to main | 2 | 163 s | 177 s | 177 s |
| pull request | 18 | 159 s | 197 s | 197 s |

p95 is about 3.1 minutes, inside the 10-minute target. It was 96 s on
2026-12-02. Look for the cause if p95 stays above 5 minutes. Percentiles use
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
| Hardcoded user-facing string | `d14-hardcoded-string` | active |

Two of six classes are pending and are `it.todo` plus an absence guard, not
skips ([flaky-protocol.md](flaky-protocol.md#what-counts-as-a-skip)).

## Native E2E

native E2E prototype measured on Android — S13 2/20 failed before the launch fix, 0/20 after (owner threshold: at most 1 in 20); not a gate

Task 8's prototype ran under the owner's route B approval
([PR #52](https://github.com/luandro/guia-la/pull/52#issuecomment-7819061989)).
`.maestro/smoke.yaml` checks three things: the app opens, the destination
renders, and a place detail opens. `.github/workflows/native-e2e.yml` builds
the app on the runner, at $0 with no secrets, and runs the flow on an Android
emulator. It runs only on a manual dispatch and the weekly schedule, never per
pull request, and it is not a required check.

The scheduled run is one batch of 20 iterations. The job fails if any
iteration fails. A batch with more than 1 failed iteration exceeds the owner's
threshold and triggers the quarantine protocol
([flaky-protocol.md](flaky-protocol.md)).

Emulator setup failures are a separate infrastructure class. One example is
`An error occurred while preparing SDK package Android Emulator: Premature EOF`,
seen on run 50328780134 attempt 2. It happens before any iteration starts, so
it is not a smoke iteration result and does not count toward the owner's
threshold. The workflow has no automatic retry: whoever triages the failed
run reruns the failed job once by hand (`gh run rerun <run id> --failed`)
within the APK artifact's 7-day retention, and reruns all jobs after that. A
second setup failure leaves that week's batch unmeasured. It is reported
separately from the iteration counts
([evidence](../evidence/2026-12/p05-8-emulator-proto/README.md#verification-at-e506e81)).

The phase acceptance item stays unchecked
([phase-05.md:209](../../planning/src/phases/phase-05.md#L209)). This is a
measured prototype, not a pass. Three items are still open:

- **The flake rate is measured against an owner threshold.** Before the launch fix, 18 of
  20 iterations passed. Both stopped at the first checkpoint. The one with
  logs was a Maestro launch race, not an app defect; the other has no captured
  cause (unclassified). After the fix, which clears app state before Maestro
  launches the app, 20 of 20 passed. Observed failures went from 2/20 to 0/20
  across a small number of emulator boots (4 before, 2 after)
  ([simulators.md](../pipeline/simulators.md#phase-05-outcome-prototype-measured-decision-pending),
  [evidence](../evidence/2026-12/p05-8-emulator-proto/README.md)). The owner set
  the threshold on 2026-12-18 (Owner approvals below).
- **iOS is not measured.** The approval covers the Android emulator only.
- **The free plan still has no Maestro jobs.** EAS Workflows on Free gives 60
  CI/CD minutes and no Maestro jobs ([budget.md:25](../pipeline/budget.md#L25)).
  Route B does not use them.

## Activation routes

- **A. EAS build.** Not taken. The owner chose route B.
- **B. $0 prototype on a runner build.** Taken on 2026-12-17 and measured on
  2026-12-18 (above). A workflow run costs 15 to 21 runner minutes, which is
  free while the repository is public. The weekly batch of 20 is estimated at
  about 18 to 31 minutes (build 11 to 16.5, emulator boot 1.5 to 2, 16 to 37 s
  per passing iteration, failing iterations about 72 s). It is an estimate,
  not measured.

## Owner approvals

Both approved 2026-12-17 in the [#52 comment](https://github.com/luandro/guia-la/pull/52#issuecomment-7819061989).

- The real-device smoke list for RC: approved, with additions; the list is in
  [flaky-protocol.md](flaky-protocol.md#real-device-smoke-list-for-rc).
- The prototype-or-defer route: the owner wrote "I authorize the $0 prototype,
  option B: build on the GitHub runner, Android emulator, one Maestro flow run
  20 times. It stays non-required on pull requests. No paid plan." PR 05-8
  builds the flow and measures it (above).
- **S13 threshold (owner, 2026-12-18, [PR #129](https://github.com/luandro/guia-la/pull/129#issuecomment-7837070136)):** "the weekly Android emulator smoke (S13) may fail at most 1 in 20 runs (5%) after the launch-race fix; above that, use the quarantine protocol". After the fix 0 of 20
  failed, within it. Making the run a required or per-PR check would need a separate owner decision.

## Activation trigger

Each weekly run is compared with the owner's S13 threshold above; above it,
the quarantine protocol applies. The run stays evidence only, not a gate. The status line stays as it is, and the checklist item stays
unchecked. Silence or the passage of time never turns it into a pass.
