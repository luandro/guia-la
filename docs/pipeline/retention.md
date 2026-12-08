# Artifact and log retention

Phase 04, PR 04-10. What each workflow keeps, for how long, and what it must
never contain. Facts checked on 2026-12-01.

## Retention

| What | Where | Kept for | Set by |
| --- | --- | --- | --- |
| Workflow run logs | GitHub Actions | 90 days (default; public repositories can set 1 to 90) | Repository setting ([docs](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)) |
| Native build evidence (`native-build-evidence-<platform>-<sha>-<attempt>`) | Actions artifact from `native-builds.yml` | 30 days | `retention-days: 30` |
| Visual diff images (`visual-diffs-<sha>-<attempt>`, on failure only) | Actions artifact from `ci.yml` | 14 days | `retention-days: 14` |
| Test report (`test-report-<sha>-<attempt>`: Vitest page and Playwright HTML report; linked from the job summary and the PR template) | Actions artifact from `ci.yml` (`e2e` job), uploaded even when a test failed, fork PRs included (D-22) | 7 days | `retention-days: 7` |
| RevEngine review output (`rev-engine-prime-pr-<n>`) | Actions artifact from `review.yml` | 90 days (default) | not set |
| Job summaries | The run page | Presumably as long as the run (inferred, not documented) | GitHub; each step's summary is limited to 1 MiB |
| EAS builds, their logs and binaries | expo.dev | Unknown for the Free plan. Each build carries an `expirationDate`; read it from the first build's evidence record | Expo |

## Native build evidence

`native-builds.yml` submits with `--no-wait --json`. `tools/native-evidence/evidence.mjs` keeps an **allowlist** of the build object:
- `id`, platform and profile;
- status, distribution and simulator flag;
- SDK and app versions;
- commit hash;
- created and expiry dates;
- the expo.dev build page URL;
- the workflow's commit, run id and attempt, plus the pull request head commit when there is one (on a pull request the workflow's commit is GitHub's merge commit);
- the Expo owner account name, as part of the build page URL. For a personal Expo account, that is a username.

Only plain strings, numbers and booleans are copied.

It drops everything else, by construction:
- commit messages;
- the initiating user's name;
- signed artifact and log URLs;
- error text.

It fails the job, and writes no record, in these cases:
- EAS returns no build;
- a build is for another platform or profile;
- a build's commit differs from the workflow's. EAS reads `git rev-parse HEAD` of the checkout, which is `GITHUB_SHA` on every trigger.

**Checksums:** a `--no-wait` submission has no binary yet, so the record has no sha256. It gets one once `EXPO_TOKEN` exists and builds finish: download the binary from the build page, run `sha256sum`, and record it with the build id. That step is not automated yet, and neither is collecting the finished build's logs. Both are the first follow-ups once real builds run, so phase task 10 stays partly open until then.

## Never retained

- Secret values. Workflows reference secrets by name only ([credentials](credentials.md)), and `require-env.sh` never prints a value.
- Expo Atlas files and source maps. The bundle scan fails the gate if either appears in `dist` ([plan, PR 04-5](../features/phase-04-ci/plan.md)).
- Environment dumps. No workflow uploads `env`, `.env*` or the EAS project config.

Screenshots: native builds produce none in Phase 04. The Maestro flows of Phase 05 will add them ([simulators](simulators.md)).
