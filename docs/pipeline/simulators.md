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
| S12 | Real EAS build minutes per workflow | **Not measured.** No EAS build has run: `EXPO_TOKEN` and `eas init` are owner actions ([credentials](credentials.md)). The PR #40 label demo (run 46772108474) stopped at the missing secret, before any submit. |
| S13 | Flake rate of a Maestro smoke flow on the GitHub Actions emulator | **Not measured.** Phase 04 has no Maestro flow; Phase 05 task 8 writes the first one. |

Phase 05 can measure both without spending money:

- **S13:** run one smoke flow, for example "app opens", about 20 times on the Option B Android emulator. Record passes, failures and minutes per run. Measure iOS on a macOS runner the same way.
- **S12:** read the minutes from the first EAS builds after the owner adds `EXPO_TOKEN`. Record them next to the actuals in [budget.md](budget.md).

## What Phase 05 decides

1. Where native E2E runs. Option A needs a paid plan, so the choice is between
   B and C unless the owner changes D-16.
2. Where option B gets its binary: an EAS build, or a build on the runner.
3. The cadence. The phase plan proposes nightly or release candidates, never
   per PR (review §8.4). Any cadence must stay inside the budget.

Agent recommendation, not a decision: choose option B with a build on the runner. It costs nothing and spends no EAS builds. Accept it only if S13 shows an acceptable flake rate.

## Open questions

- Whether Expo's Free plan will get any simulator minutes when "Coming soon"
  ends (unknown).
- Whether the repository stays public; option B's $0 depends on it (macOS
  runner minutes are billed on private repositories).
