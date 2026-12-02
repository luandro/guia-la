# Security gates

Phase 05, PR 05-7b (workflow half of plan row 05-7). Two jobs in
`.github/workflows/ci.yml`, both in the Fast gate's `needs`, so its
all-success rule makes them required. Merging this PR needs a recorded owner
approval (workflow file).

| Job | Failure class it catches | Runs |
|---|---|---|
| `gitleaks` | A secret-shaped string committed anywhere in the scanned range | Pull request: commits `base..head`. Push to main: full history. |
| `dependency-review` | A dependency change that adds a high or critical advisory | Always runs; applies only on a pull request that changes a manifest, lockfile or workflow file. |

## gitleaks

- MIT binary, not `gitleaks-action` (needs a `GITLEAKS_LICENSE` on organization repos and is not MIT since v2).
- Pinned: `GITLEAKS_VERSION` 8.30.1 and the SHA-256 of the linux x64 tarball. The job checks the hash before extracting or running anything. Source of the hash: <https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_checksums.txt>. Bump both together.
- Pre-flight `scripts/ci/gitleaks-pr-guard.sh` (pull requests): fails closed when either SHA is empty or not a commit (gitleaks would scan an empty range and exit 0), and fails when the PR changes `.gitleaksignore` or `.gitleaks.toml` at any depth, because the PR would control its own scan rules. Approval: the guard passes when the latest `gitleaks-config-approved` label event on the PR is a `labeled` by the repository owner. It queries `gh api repos/{repo}/issues/{n}/events` live (a re-run reuses the old event payload), so the owner adds the label and then re-runs the job. Labeled by anyone else, labeled then unlabeled, or any API error fails closed. Only this job holds `pull-requests: read` and `issues: read`. This PR adds `.gitleaksignore`, so it needs that label from the owner.
- The scan uses `--log-opts="-m $BASE_SHA..$HEAD_SHA"` (push: `-m`). `-m` also diffs merge commits, which plain `git log -p` skips, so a secret added only in a conflict resolution is caught (verified locally with a merge-only canary: exit 0 without `-m`, exit 1 with it). It was chosen over an extra `gitleaks dir` pass, which would rescan fixtures without fingerprints.
- `--redact` hides the secret; the log names rule, file, line and commit, never the value. Exit code 1 on any finding fails the job.
- Reviewed false positives go in `.gitleaksignore` as fingerprints with a reason. One entry exists: a fixture in `tools/bundle-scan/bundle-rules.test.ts` that builds a fake token from fragments. The ignore matches by commit hash, so a history rewrite invalidates it.
- Complements, does not replace, trufflehog (`secrets` job) and `pnpm bundle:scan`.

## dependency-review

- No job-level path filter and no error-swallowing flag: a skipped job is not `success` and would fail the Fast gate. Applicability is decided in the first step by `scripts/ci/dependency-review-applies.sh`.
- The diff is three-dot (`base...head`, the PR's own changes since the merge base) and NUL-separated, so later changes on main and non-ASCII paths are handled. A missing or malformed decision fails the job.
- Push, or no change to `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `package-lock.json`, `yarn.lock`, `.github/workflows/` or `.github/actions/`: the job logs "not applicable" and succeeds. A git error fails the job.
- Otherwise `actions/dependency-review-action` (pinned by commit SHA) runs with `fail-on-severity: high`; no `warn-only`, no PR comment.
- Free on public repositories and needs the dependency graph (on by default there; inferred, verify in Settings > Advanced Security).

## Tests

`tools/ci-security/workflow.test.ts` pins the job shape (needs, permissions, timeouts, SHA pins, checksum before extract, `--redact`, no `continue-on-error`, no `warn-only`) and runs the applicability script against temporary git repos.

## Follow-up

`pnpm credentials:check` and the hardcoded-string ESLint rule are PR #53. Wire `credentials:check` into the `workspace` job after #53 merges; that is a second workflow edit and needs its own owner approval.
