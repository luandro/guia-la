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
- Pre-flight `scripts/ci/gitleaks-pr-guard.sh` (pull requests) fails closed when either SHA is empty or not a commit (gitleaks would scan an empty range and exit 0). It also guards against a PR controlling its own scan: a change to `.gitleaksignore`, `.gitleaks.toml` or `.gitattributes` at any depth, to anything under `scripts/ci/`, or a line carrying the gitleaks inline allow directive that ANY commit of `base..head` adds (gitleaks scans every commit, so a net diff would miss add-then-remove). The directive scan reads `git log -p -m -U0 --text` from a temp file and counts only additions inside hunks, so a `++ ` content line and a diff over 64 KB are handled. A git error (for example no merge base) fails closed.
- Approval is bound to the exact head commit. The guard passes only if an issue comment on the PR, by the repository owner (login compared case-insensitively), has a line exactly `gitleaks-config-approved <full 40-char head sha>`. It reads `gh api --paginate --slurp repos/{repo}/issues/{n}/comments` live, so a re-run sees comments posted after the event; a later push changes the SHA and voids the approval. The owner posts the line after reviewing that exact head, then re-runs the job. Any API or parse error fails closed. Only this job holds `pull-requests: read`.
- Agents must never post the approval line: they share the owner's `gh` login, so the login does not prove a human decided. The PR evidence must say who posted it and when.
- `github.repository_owner` is a user login today. If the repository moves to an organization, no comment author will match it and the guard fails closed permanently; change the owner check (an org admin or team) in the same move.
- This PR changes `scripts/ci/`, so it needs the approval line for its final head.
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

## Trust model and limits

- Both pull request steps run the BASE copy of `scripts/ci/gitleaks-pr-guard.sh` and `scripts/ci/dependency-review-applies.sh` (`git show $BASE_SHA:...`), so a PR cannot edit the script that judges it. The loaders fail closed when `BASE_SHA` is empty or not a commit; the PR copy runs only when the base commit resolves and the script is absent there (this PR, first introduction). Remove that fallback in a follow-up once the scripts are on main. the guard treats the new `scripts/ci/` files as a guarded change that needs the owner's head-SHA approval. Edits to `ci.yml` itself are not covered by this: they rely on governance review (`.github/workflows/` needs a recorded owner approval).
- gitleaks honors a `-diff` or `binary` attribute and then skips the file (verified with 8.30.1: a canary behind `-diff` exits 0). The scan step sets `GIT_ATTR_SOURCE` to the base commit so attributes come from the base, not the PR (verified: exit 1 with it). `.gitattributes` is also a guarded path. A binary file that never carried an attribute is still not text-scanned by gitleaks; `pnpm bundle:scan` and trufflehog are the other layers.
- An edited approval comment does not count (`updated_at` must equal `created_at`); the owner posts a fresh comment.
- `-m` diffs a merge commit against every parent, so if an approved inline allow directive ever lands on main, a later PR that merges main into itself shows it as added and needs approval again. That fails closed, not open.
