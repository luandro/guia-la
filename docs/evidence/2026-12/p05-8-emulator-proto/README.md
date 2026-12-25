# S13 measurement: Maestro smoke flow on the GitHub Actions Android emulator

PR 05-8 prototype, route B, approved by the owner on
[PR #52](https://github.com/luandro/guia-la/pull/52#issuecomment-7819061989):
"build on the GitHub runner, Android emulator, one Maestro flow run 20 times.
It stays non-required on pull requests. No paid plan."

Measured 2026-12-18 on `ubuntu-latest`. The app was built on the runner
(`expo prebuild` and Gradle `assembleRelease`, x86_64), with no EAS build and
no secret. The emulator was API 34, `google_apis`, x86_64, with KVM.
Maestro was `cli-2.14.0`. The flow was `.maestro/smoke.yaml`.

## How the runs were triggered

`native-e2e.yml` runs only on `workflow_dispatch` and a weekly schedule.
`workflow_dispatch` works only once the file is on `main`, so each measurement
used a temporary twin with a push trigger. Each twin matched
`native-e2e.yml` at the commit it ran on, not the final head:

- [native-e2e-s13-temp.yml.txt](native-e2e-s13-temp.yml.txt) ran on 4d47022,
  5ec144f and bfaaaa2 (first measurement). It differed from that commit's
  `native-e2e.yml` in four places: the name, a push trigger for this branch,
  a per-run concurrency group, and `repeat` defaulting to 5. It predates
  `APP_ID`, so restoring it against the current `run-flows.sh` exits 2 until
  `APP_ID` is added.
- [native-e2e-s13-temp-2.yml.txt](native-e2e-s13-temp-2.yml.txt) ran on
  67293f4, which is 30d0c83 plus the twin (second measurement). It had the
  same four differences, with `repeat` defaulting to 10.
- `native-e2e-verify-temp.yml` sits on the throwaway branch
  `p05-8-verify-e506e81` (67771b0, which is e506e81 plus the twin). It has the
  same four differences, with `repeat` defaulting to 10. It was never on this
  PR's branch.

- A second `native-e2e-verify-temp.yml` sits on the throwaway branch
  `p05-8-verify-cfe34a7` (5203829, which is e6e4d3f plus the twin and its entry
  in `scripts/check-ci-steps.mjs`). It differs only in the name, the push
  trigger and the concurrency group, so it ran the weekly default of 20.

The final head differs from the first two twins in ways the twins did not
exercise: the APK is downloaded by artifact id, the launch guard checks the
exact `pidof` status, the schedule defaults to 20 iterations, and the
flagship widgets are composed before `expo prebuild`. The two verifications
below exercise these.

## First measurement: before the launch fix

| Workflow run (attempt) | Commit | Build job | E2E job | Job start to "Emulator booted" | Flow iterations (seconds) | Result |
| --- | --- | --- | --- | --- | --- | --- |
| [50191310765](https://github.com/luandro/guia-la/actions/runs/50191310765) (1) | 4d47022 | 4 min 31 s, failed | skipped | not reached | none | Config bug: Gradle step lacked `APP_ENV`; fixed in 5ec144f. Not a flake. |
| [50193096141](https://github.com/luandro/guia-la/actions/runs/50193096141) (1) | 5ec144f | 16 min 25 s | 4 min 16 s | 91 s | pass 37, pass 29, pass 24, pass 27, pass 23 | 5/5 |
| [50193096141](https://github.com/luandro/guia-la/actions/runs/50193096141) (2) | 5ec144f | 14 min 41 s | 4 min 40 s | 97 s | pass 27, pass 28, pass 21, pass 16, **fail 71** | 4/5 |
| [50228131869](https://github.com/luandro/guia-la/actions/runs/50228131869) (1) | bfaaaa2 | 11 min 10 s | 4 min 7 s | 90 s | pass 28, **fail 72**, pass 16, pass 13, pass 15 | 4/5 |
| [50228131869](https://github.com/luandro/guia-la/actions/runs/50228131869) (2) | bfaaaa2 | 11 min 11 s | 4 min 9 s | 93 s | pass 37, pass 32, pass 26, pass 20, pass 19 | 5/5 |

Job times come from the Actions API (`started_at` to `completed_at`).
Iteration seconds come from each run's `results.tsv`. Its exit column is 0
for a pass, Maestro's exit status for a failed flow, `pm clear`'s exit status
when preparation failed, 90 when adb failed while waiting for the app process
to exit, and 91 when the process was still alive after 20 polls. A
preparation failure records 0 seconds. The boot column runs from the E2E job
start to the emulator runner's "Emulator booted" log line, so it includes KVM
setup, the APK download and the Maestro install.

- **Flow iterations:** 20 in total, 18 passed and 2 failed. The same build
  passed the other iterations. One failure was a Maestro launch race
  (classified below); the other has no captured cause (unclassified).
- **Passing iteration time:** 13 to 37 s.
- **Runner minutes, completed workflow runs:** 15.3 to 20.7 minutes each
  (build plus E2E jobs), about 71 minutes for the four. The failed config run
  adds 4.5 minutes. All are $0 on this public repository.
- **Between 5ec144f and bfaaaa2**, only the Maestro output flags changed
  (screenshots and logs now reach the artifact). The app, flow and emulator
  were the same.

## Second measurement: after the launch fix

The fix was in commits 7e80417 (tests, red first) and 30d0c83.

- `scripts/native-e2e/run-flows.sh` runs `adb shell pm clear la.guia.app.preview`
  before each iteration. It then polls `pidof` until the app process is gone.
  This preparation is not counted in the iteration seconds.
- `.maestro/smoke.yaml` launches with `clearState: false` and
  `stopApp: false`.

The reason comes from the Maestro cli-2.14.0 source:

- `Orchestra.kt` `launchAppCommand` runs `clearAppState`, which is
  `pm clear`, then sets permissions.
- It then calls `launchApp` with `stopIfRunning` defaulting to true, which
  runs `am force-stop` (`AndroidDriver.kt`) right before the launch.

| Workflow run (attempt) | Commit | Build job | E2E job | Job start to "Emulator booted" | Flow iterations (seconds) | Result |
| --- | --- | --- | --- | --- | --- | --- |
| [50234962435](https://github.com/luandro/guia-la/actions/runs/50234962435) (1) | 67293f4 | 12 min 8 s | 5 min 38 s | 96 s | 33, 27, 26, 22, 20, 18, 17, 17, 17, 17 | 10/10 |
| [50234962435](https://github.com/luandro/guia-la/actions/runs/50234962435) (2) | 67293f4 | 12 min 11 s | 5 min 36 s | 108 s | 33, 23, 23, 21, 19, 18, 16, 17, 17, 17 | 10/10 |

- **Flow iterations:** 20 in total, 20 passed.
- **Passing iteration time:** 16 to 33 s.
- **Runner minutes:** about 17.8 per workflow run, about 36 for the two.
  The cost is $0.
- **Clears ran:** the attempt 1 job log shows 11 `Success` lines, one from
  `adb install` and one from each of the 10 `pm clear` calls.
- **Limits:** 0 failures in 20 runs is a small sample. Observed failures went
  from 2/20 to 0/20 across a small number of emulator boots (4 before, 2
  after); it does not prove the race can never happen. Each run
  booted one emulator and ran 10 iterations, against 5 in the first
  measurement. Commit 67293f4 is the temporary twin on top of 30d0c83; the
  app, flow and script are those of 30d0c83.

## Verification at e506e81

Run [50328780134](https://github.com/luandro/guia-la/actions/runs/50328780134)
was on the throwaway branch `p05-8-verify-e506e81` (67771b0). The PR comment
with the details is
[#issuecomment-7846032669](https://github.com/luandro/guia-la/pull/129#issuecomment-7846032669).

| Attempt | Jobs | Key log lines | Result |
| --- | --- | --- | --- |
| 1 (fresh run) | build 16 min 8 s, emulator 4 min 47 s | `artifact-ids: 17241538821`, `Artifact download completed successfully.` | `Maestro smoke flow: 10/10 run(s) passed` (14 to 27 s each) |
| 2 (emulator job rerun alone) | emulator only; the build was not rerun | Same `artifact-ids: 17241538821`, `Artifact download completed successfully.`, then `An error occurred while preparing SDK package Android Emulator: Premature EOF.` and `error: could not connect to TCP port 5554: Connection refused` | Infrastructure failure before any iteration; no smoke result |
| 3 (failed job rerun) | emulator only, 5 min 36 s | Same artifact id downloaded | `Maestro smoke flow: 10/10 run(s) passed` (16 to 34 s each) |

- **Download path:** attempt 1 downloaded the APK by id from a fresh build.
  Attempts 2 and 3 reused the attempt 1 build's artifact without rebuilding.
- **Launch guard:** all 20 iterations reached Maestro. At e506e81 that
  happens only after the device shell prints exactly `rc=1`; anything else
  records code 90 or 91 and skips Maestro.
- These 20 iterations are verification, not part of the S13 counts above.
  The attempt 2 failure belongs to the emulator setup class described in
  [simulators.md](../../../pipeline/simulators.md).

## Verification on current main (e6e4d3f)

`main` changed after the first verification: the app config now needs
`pnpm compose --profile flagship` before `expo prebuild`. Commit cfe34a7 adds
that step. Run
[51125018309](https://github.com/luandro/guia-la/actions/runs/51125018309)
(attempt 1, 2026-12-22) exercised it on 5203829.

| Jobs | Key log lines | Result |
| --- | --- | --- |
| build 10 min 9 s, emulator 6 min 43 s (booted 90 s after the job started) | `artifact-ids: 17576177020`, `Artifact download completed successfully.` | `Maestro smoke flow: 20/20 run(s) passed` (23, 21, 19, 18, 14, then 13 to 14 s each) |

These 20 iterations are also verification, not part of the S13 counts.

## Test runs (red, then green)

Each change below was committed as a failing test first. Output comes from
`VITEST_MAX_WORKERS=3 pnpm vitest run tools/native-e2e`.

| Red commit | Red run | Green commit | Green run |
| --- | --- | --- | --- |
| bda5db1 (first tests) | `Test Files  3 failed (3)`, `Tests  5 failed (5)` (ENOENT for missing files, exit 127) | 2b3c15a | `Tests  23 passed (23)` |
| 830caed (per-run Maestro artifacts) | `AssertionError: expected 'test …' to contain '--test-output-dir …'`, `Tests  1 failed \| 23 passed (24)` | bfaaaa2 | `Tests  24 passed (24)` |
| 7e80417 (state cleared outside launchApp) | `FAIL … clears the app id the smoke flow launches`, `Tests  4 failed \| 24 passed (28)` | 30d0c83 | `Tests  28 passed (28)` |
| 2c71d28 (weekly batch, artifact id, fail-closed guard, REPEAT) | `FAIL … runs a batch of 20 on the weekly schedule`, `FAIL … exposes the uploaded APK's artifact id from the build job`, `FAIL … downloads the APK by artifact id, not by name`, `Tests  19 failed \| 26 passed (45)` | deab46e | `Tests  45 passed (45)` |
| 9eae9f2 (exact pidof status) | `× records 90 for the unexpected pidof status rc-127 and skips Maestro`, the same for `rc-10` and `rc-1x`, `Tests  3 failed \| 46 passed (49)` | e506e81 | `Tests  49 passed (49)` |
| b77c675 (compose step before prebuild) | `Tests  1 failed \| 51 passed (52)` | cfe34a7 | `Tests  52 passed (52)` |

b77c675 also adds tests for the Gradle environment and for a failed
`pm clear`. Those passed at once, because the behaviour already existed.

Commit e6e4d3f answers an existing test on `main`:
`scripts/check-ci.test.ts > accounts for every workflow file` failed
(`1 failed | 14 passed`) until `native-e2e.yml` was listed as CI-only, then
`Tests  15 passed (15)`.

## Flake classification (first measurement)

Both failures stopped at checkpoint 1: `Assertion is false: "Choose your
language" is visible` after the 60 s wait, about 71 s per iteration.

- **50228131869 attempt 1, iteration 2: harness race, not an app defect.**
  The artifact has full logs. Its screenshot
  ([fail-run-2-splash.png](fail-run-2-splash.png)) shows the splash screen
  with no app UI. `device-logcat.txt` shows Maestro's `launchApp` with
  `clearState` starting the app process and then killing it 25 ms later.
  Android's starting window stayed on screen with no process behind it:

  ```text
  05:08:11.785 I/ActivityManager: Start proc 5127:la.guia.app.preview/u0a192 for next-top-activity {la.guia.app.preview/la.guia.app.preview.MainActivity}
  05:08:11.810 I/ActivityManager: Killing 5127:la.guia.app.preview/u0a192 (adj -10000): remove task
  05:08:11.873 I/Zygote  : Process 5127 exited due to signal 9 (Killed)
  05:08:21.785 W/ActivityManager: Process ProcessRecord{57d82e9 5127:la.guia.app.preview/u0a192} failed to attach
  ```

  The process wrote no JavaScript or native error before it was killed.
- **50193096141 attempt 2, iteration 5: same symptom, cause not captured.**
  The failure message and duration (71 s) match. That run predates bfaaaa2,
  so its artifact holds only the JUnit file and no logcat. It is counted as a
  failure and left unclassified.

## Screenshots (50228131869 attempt 1, iteration 1)

- [01-app-opens.png](01-app-opens.png): the language picker.
- [02-destination.png](02-destination.png): "Places in Cotijuba" from the
  synthetic fixtures.
- [03-place-detail.png](03-place-detail.png): the "Ponta Norte Beach" detail
  page.
