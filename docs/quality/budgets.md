# Quality budgets

Phase 05. Sections land with their own PRs: 05-8 records the native E2E
deferral below; 05-10 adds the fast-gate composition and the under-10-minute
time budget ([phase-05.md:75](../../planning/src/phases/phase-05.md#L75)).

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
