# Artifact and log retention

Phase 04, PR 04-10. What each workflow keeps, for how long, and what it must
never contain. Facts checked on 2026-12-01.

## Retention

| What | Where | Kept for | Set by |
| --- | --- | --- | --- |
| Workflow run logs | GitHub Actions | 90 days (default; public repositories can set 1 to 90) | Repository setting ([docs](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)) |
| Native build evidence (`native-build-evidence-<platform>-<sha>-<attempt>`) | Actions artifact from `native-builds.yml` | 30 days | `retention-days: 30` |
| Visual diff images (`visual-diffs-<sha>-<attempt>`, on failure only) | Actions artifact from `ci.yml` | 14 days | `retention-days: 14` |
| RevEngine review output (`rev-engine-prime-pr-<n>`) | Actions artifact from `review.yml` | 90 days (default) | not set |
| Job summaries | The run page | As long as the run's logs | GitHub; each step's summary is limited to 1 MiB |
| EAS builds, their logs and binaries | expo.dev | Unknown for the Free plan. Each build carries an `expirationDate`; read it from the first build's evidence record | Expo |

## Native build evidence

`native-builds.yml` submits with `--no-wait --json`. `tools/native-evidence/evidence.mjs` keeps an **allowlist** of the build object:
- `id`, platform and profile;
- status, distribution and simulator flag;
- SDK and app versions;
- commit hash;
- created and expiry dates;
- the expo.dev build page URL;
- the workflow's commit, run id and attempt;
- whether the build's commit matches the workflow's.

It drops everything else, by construction:
- commit messages;
- the initiating user's name;
- signed artifact and log URLs;
- error text.

It fails the job when EAS returns no build, or a build for another platform or profile.

**Checksums:** a `--no-wait` submission has no binary yet, so the record has no sha256. It gets one once `EXPO_TOKEN` exists and builds finish: download the binary from the build page, run `sha256sum`, and record it with the build id. That step is not automated yet. It is the first follow-up once real builds run.

## Never retained

- Secret values. Workflows reference secrets by name only ([credentials](credentials.md)), and `require-env.sh` never prints a value.
- Expo Atlas files and source maps. The bundle scan fails the gate if either appears in `dist` ([plan, PR 04-5](../features/phase-04-ci/plan.md)).
- Environment dumps. No workflow uploads `env`, `.env*` or the EAS project config.

Screenshots: native builds produce none in Phase 04. The Maestro flows of Phase 05 will add them ([simulators](simulators.md)).
