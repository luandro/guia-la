# Build prompt: per-PR QA pipeline

Paste everything below the line into Antigravity, run from a clone of
`luandro/guia-la` on `main`.

---

You are building the per-PR QA pipeline for the guía.la repository. Read
these files first, in this order, and follow them over anything in this
prompt if they disagree:

1. `AGENTS.md` (development method, verification, worktrees, review tiers)
2. `docs/features/pr-qa-pipeline/intent.md`
3. `docs/features/pr-qa-pipeline/spec.md` (requirements QA-R1 to QA-R14)
4. `docs/features/pr-qa-pipeline/plan.md` (order of work, tests, risks)
5. `REVIEW.md`, `docs/security/APPROVAL-LIST.md`, `docs/evidence/PR-EVIDENCE.md`
6. `.github/workflows/web-preview.yml`, `.github/workflows/review.yml` and
   `tools/web-preview/` (the trust model and code style to copy)

**Goal.** Deliver plan steps 1, 2 and 3 as separate pull requests against
`main`. Steps 1 and 2 can run in parallel; step 3 builds on step 2. Then stop
and report: steps 4 to 9 are a later round that starts only at the owner's
word, after the cotiju.app launch.

**Launch week care:** other agents are landing the cotiju.app launch at the
same time. Rebase on `main` before each PR. Touch no path listed in
`NATIVE_PATH_PATTERNS` (`tools/native-trigger/decide.mjs`), because those
start paid native builds. Do not change `tools/launch/` in this round.

**How to work, for every step:**

- Create a worktree: `git worktree add .worktrees/<step-slug> -b <step-slug>`.
- Test first. Commit the failing tests alone, run them, keep the verbatim
  output, then implement until green without editing those tests. Quote both
  runs in the PR.
- Run `pnpm install --frozen-lockfile` once, then `./scripts/check.sh`, and
  quote its last lines. It must end with `check: OK`.
- Open the PR with the repository template (`.github/PULL_REQUEST_TEMPLATE.md`),
  naming the step and the requirement ids it covers (for example
  "Step 2, QA-R3 and QA-R4"). Mark it ready for review, not draft.
- Add `@codex review` as a PR comment after opening.
- If the implementation diverges from `plan.md`, update `plan.md` in the same
  PR and say why.

**Rules you must not break:**

- Never merge a PR. The owner merges.
- Never weaken, skip or delete an existing test, check, hook or required job.
- Never add a dependency unless the step cannot be done without it; if you
  must, say why in the PR and pin the exact version. Do not change the
  lockfile otherwise.
- Never put a secret, token or personal data in code, logs, comments or
  artifacts. Never create a Cloudflare resource, deploy anything, or create
  or change a repository secret or variable. Name what the owner must set in
  the PR's Risks section instead.
- Any job that runs PR code holds no token. A job that holds a token checks
  out the default branch and treats downloaded artifacts as data, exactly as
  `web-preview.yml` does. Model steps hold only the model token; GitHub steps
  hold only the GitHub token.
- Model output is untrusted data: validate it against the schema, escape it,
  cap its length and never execute it.
- New and changed workflow files need the owner's approval before merge;
  state that in each PR that touches `.github/workflows/`.
- Use only the free tiers already in use (D-08).

**Stop and report instead of guessing when:** a requirement contradicts the
code you find; a step needs a secret, a cloud resource or an owner decision
not listed in the plan; the same test fails twice after two different fixes;
or a step would need to touch a governance file listed in QA-R8, except
`.github/workflows/` edits that the plan names for that step, which go ahead
and still need the owner's approval before merge.

**When each PR is open, report back in this form:**

```
Step <n>: <PR URL>
Covers: <requirement ids>
Red run: <one quoted line>
Green run: <one quoted line>
check.sh: <last line>
Owner needs to: <action, or "nothing">
Deviations from plan.md: <none, or what and why>
```
