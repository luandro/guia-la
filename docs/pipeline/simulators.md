# Simulator strategy note

Phase 04, PR 04-9. Hands a decision to Phase 05: where native end-to-end
tests (Maestro smoke flows, Phase 05 task 8) run. This note lists the options,
their costs under the $0 ceiling ([D-16](../../planning/decisions.md)), and the
measurements that exist. **It does not decide.**

Facts checked on 2026-12-01; sources are linked inline.

## Options

| Option | What runs where | Cost under D-16 | Needs |
| --- | --- | --- | --- |
| A. Expo cloud simulators and Maestro jobs on EAS Workflows | Expo-hosted iOS simulator and Android emulator; Maestro test jobs in an EAS workflow | **Not available on the Free plan.** Simulators show "Coming soon" on Free; Maestro test jobs are not offered on Free ([pricing](https://expo.dev/pricing)) | A paid plan: Starter, $19/month ([pricing](https://expo.dev/pricing)). That needs a new owner decision |
| B. GitHub Actions emulator and simulator | Android emulator on `ubuntu-latest` with KVM ([GitHub changelog, 2024-04-02](https://github.blog/changelog/2024-04-02-github-actions-hardware-accelerated-android-virtualization-now-available/); [android-emulator-runner](https://github.com/ReactiveCircus/android-emulator-runner)); iOS simulator on a macOS runner; Maestro CLI on both | $0 while the repository is public: standard runners, macOS included, are "free and unlimited" on public repositories ([runners](https://docs.github.com/en/actions/concepts/runners/github-hosted-runners)) | An app binary per run (see below). The repository stays public |
| C. Local only | A developer's emulator or simulator, run by hand | $0 | People's time; no CI evidence |

### Paid prices, for reference

These need an owner decision and do not fit the $0 ceiling.

- **Cloud simulators:** $0.10 a minute for iOS or Android, billed per second. Starter and above include 60 minutes a month until 2027.
- **Maestro test jobs:** $0.05 each, plus CI/CD minutes. The rates are $0.018 to $0.035 a minute on Linux and $0.075 to $0.15 on macOS. Whether the $0.05 is charged per job or per minute is inferred from the row label.

Source for all three: [pricing](https://expo.dev/pricing), plain text at [pricing.md](https://expo.dev/pricing.md).

### Where option B gets its app binary

- **An EAS build:** each run spends one build from the 15 + 15 monthly allowance ([budget](budget.md)). A weekly cadence would take 4 or 5 builds per platform, on top of the builds `native-builds.yml` already spends.
- **A build on the runner itself:** `expo prebuild`, then Gradle on Linux for Android, or `xcodebuild` for an iOS simulator on macOS. No Apple account is needed for a simulator build (D-16). No EAS build is spent, but the job is longer. Phase 05 has not measured this yet.

## Measurements

| Id | Question | Status |
| --- | --- | --- |
| S12 | Real EAS build minutes per workflow | **First samples (PR #96 and PR #108).** Submit to finish, queue time included: Android `development` 20 and 13 minutes, iOS `development-simulator` 8 and 13 minutes. Two builds each, so not a trend. |
| S13 | Flake rate of a Maestro smoke flow on the GitHub Actions emulator | **Measured on Android, 2026-12-18 (PR 05-8 prototype).** Before the launch fix: 18 of 20 iterations of `.maestro/smoke.yaml` passed, 2 failed. The failure with logs was a Maestro `launchApp` race, not an app defect; the other has no captured cause (unclassified). After the fix (state cleared in `run-flows.sh`, `launchApp` without `clearState` or `stopApp`): 20 of 20 passed. A workflow run took 15 to 21 runner minutes before and about 18 after, build included, at $0 ([evidence](../evidence/2026-12/p05-8-emulator-proto/README.md)). iOS is not measured. |

Phase 05 can measure both without spending money:

- **S13:** run one smoke flow, for example "app opens", about 20 times on the Option B Android emulator. Record passes, failures and minutes per run. Measure iOS on a macOS runner the same way.
- **S12:** read the minutes from the EAS builds. Record them next to the actuals in [budget.md](budget.md). The first sample is there.

## What Phase 05 decides

1. Where native E2E runs. Option A needs a paid plan, so the choice is between
   B and C unless the owner changes D-16.
2. Where option B gets its binary: an EAS build, or a build on the runner.
3. The cadence. The phase plan proposes nightly or release candidates, never
   per PR (review §8.4). Any cadence must stay inside the budget.

Agent recommendation, not a decision: choose option B with a build on the runner. It costs nothing and spends no EAS builds. Accept it only if S13 shows an acceptable flake rate.

## Phase 05 outcome: prototype measured, decision pending

Phase 05, PR 05-8. On 2026-12-17 the owner authorised route (b), the $0
prototype: "build on the GitHub runner, Android emulator, one Maestro flow run
20 times. It stays non-required on pull requests. No paid plan"
([PR #52](https://github.com/luandro/guia-la/pull/52#issuecomment-7819061989)).

What exists now:

- `.maestro/smoke.yaml`: one flow with three checkpoints over the synthetic
  fixtures: the app opens, the destination renders, a place detail opens.
- `.github/workflows/native-e2e.yml` builds a release APK on the runner with
  `expo prebuild` and Gradle, signed with the template's debug keystore. It
  needs no EAS build, no `EXPO_TOKEN` and no other secret. It boots an API 34
  emulator and runs the flow `repeat` times. It uploads screenshots, logs and
  JUnit files as `native-e2e-android-<sha>-<attempt>`.
- The workflow triggers only on `workflow_dispatch` and a weekly schedule
  (Wednesday 06:41 UTC). It never runs per pull request or per push (review
  §8.4), and it is not a required check.

S13 on Android was measured twice
([evidence](../evidence/2026-12/p05-8-emulator-proto/README.md)):

1. **Before the launch fix: 18 of 20 passed, 2 failed.** Both stopped at the
   splash screen. The failure with full logs was a Maestro race. `launchApp`
   with `clearState` runs `pm clear`, then `am force-stop`, then the launch,
   back to back. Android's task cleanup killed the new app process 25 ms after
   it started, so the app did not fail. The other failure has no captured
   cause (unclassified).
2. **After the launch fix: 20 of 20 passed.** `scripts/native-e2e/run-flows.sh`
   now runs `pm clear` before each iteration and waits until the app process
   is gone. The flow's `launchApp` sets `clearState: false` and
   `stopApp: false`.

The scheduled run is one batch of 20 iterations. The job fails if any
iteration fails. A batch with more than 1 failed iteration exceeds the owner's
threshold and triggers the quarantine protocol
([flaky-protocol.md](../quality/flaky-protocol.md)).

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

Zero failures in 20 runs is a small sample. It does not prove the race is
gone. Observed failures went from 2/20 to 0/20 across a small number of
emulator boots (4 before, 2 after). A workflow run takes 15 to 21 runner
minutes, build included. The weekly batch of 20 is estimated at about 18 to 31
minutes: build 11 to 16.5, emulator boot 1.5 to 2, and 16 to 37 s per passing
iteration (about 5.3 to 12.3 minutes for 20), with failing iterations about
72 s. It is an estimate, not measured. All of it is $0 while the repository is
public.

Still open:

- **Threshold (owner, 2026-12-18, [PR #129](https://github.com/luandro/guia-la/pull/129#issuecomment-7837070136)):** "the weekly Android emulator smoke (S13) may fail at most 1 in 20 runs (5%) after the launch-race fix; above that, use the quarantine protocol". The re-measure after the fix,
  0 of 20 failed, is within it; the first measurement (2 of 20, before the fix) would not be.
- **iOS stays deferred.** The owner's approval covers the Android emulator
  only. The iOS workflow below runs by hand and has no schedule.
- The Phase 05 acceptance item for task 8 stays unchecked until the owner
  accepts the measurement.

## iOS simulator workflow (M4a)

`.github/workflows/native-e2e-ios.yml` runs `.maestro/smoke.yaml` on an
iPhone simulator on a free macOS runner (`macos-26`). It triggers only on
`workflow_dispatch`, with the same `repeat` input as Android, and has no
schedule. One job builds the flagship preview app on the runner (`pnpm
compose`, `expo prebuild`, `pod install`, then an unsigned Release build for
the arm64 simulator), boots the first available iPhone and runs the flow
`repeat` times: `scripts/native-e2e/run-flows-ios.sh` uninstalls and
reinstalls the app before each iteration and records one video per
iteration. It uploads the zipped app as `native-e2e-ios-app-<sha>-<attempt>`
(7 days) and the videos, screenshots, logs and JUnit files as
`native-e2e-ios-<sha>-<attempt>` (14 days), also when the flow fails.
**No flake rate yet:** one iPhone simulator run passed on 2026-12-24, on a
temporary branch with a longer flow
([run 51610043251](https://github.com/luandro/guia-la/actions/runs/51610043251)).
The smoke flow has not been repeated, so S13 has no iOS numbers. It is not a
required check.

## The whole visit on a phone (M4b)

Both native workflows take a `flow` input: `smoke` (the default, and what the
weekly Android run uses) or `cotijuba`. The `cotijuba` flow
(`.maestro/cotijuba.yaml`) walks language, places, boats, tides and the
moto-taxi directory against the real API Worker, started on the runner by
`scripts/native-e2e/local-api.sh` with the synthetic seed. The build of that
run alone gets `APP_API_URL=http://127.0.0.1:8787`; on Android it also allows
plain HTTP. The flow leaves each screen by the link it shows
(`back-to-places`), never by the system back or a swipe. It asserts the call
button and never taps it. No EAS build is spent.

One run of an earlier version of this flow passed on each system on
2026-12-25, on a temporary branch at e27b996: Android
([run 51699726765](https://github.com/luandro/guia-la/actions/runs/51699726765))
and iPhone
([run 51699726651](https://github.com/luandro/guia-la/actions/runs/51699726651)).
That version left the screens with the system back and a swipe.

## Open questions

- Whether Expo's Free plan will get any simulator minutes when "Coming soon"
  ends (unknown).
- Whether the repository stays public; option B's $0 depends on it (macOS
  runner minutes are billed on private repositories).
