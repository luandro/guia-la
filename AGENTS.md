# Agent notes

## XERJ (code search)

This project uses XERJ for reference coding. Before writing code that touches
unfamiliar territory: `xerj def "<symbol>"` for go-to-definition, or
`xerj search "<plain words>"` for ranked, definition-first passages.
Index a repo with `xerj autoindex <folder>`. Cite file:line for anything you rely on.

## Development method (D-15)

- **Artifacts per feature**: `docs/features/<slug>/intent.md` (problem,
  outcome, users, constraints, open questions) -> `spec.md` -> `plan.md`
  (files that change, order, risks, the tests that prove it). Update
  `plan.md` in the same commit when the implementation diverges.
- **TDD**: red, green, refactor. Commit the failing test first; quote the red
  run and the green run in the PR evidence.
- **Bug fix**: commit a failing test that reproduces it; confirm it fails for
  the expected reason; fix without editing that test.
- **Guardrails first**: each phase lands its gates (pre-commit, CI, hooks)
  before or with its first feature PR. A gate must name the failure class it
  catches; fix or remove a gate that is flaky or never catches anything.
- **i18n (D-14)**: no hardcoded user-facing string. Locales `en`, `pt-BR`,
  `es`, `fr`, `nl`, `de` are all required; a missing key fails CI.
- Never skip, delete or weaken a failing test (approval list item 12).

## Verification

Run the check command before you report done, and paste its output.

Prerequisites: Node 24 and pnpm 12.10.1 (see [README.md](README.md)), then
once per clone:

    pnpm install --frozen-lockfile

Then:

    ./scripts/check.sh

It runs the docs checks (document structure and ADR status, legacy guard,
planning build and check, hook regression tests), then `pnpm check`: format,
lint, typecheck, i18n keys, brand colors, migration guard, flaky quarantine
and unit tests. It exits non-zero on any failure. A full run ends with:

    check: OK

When the workspace checks did not run, the last line says so instead:

    check: OK (docs only; workspace checks skipped)

That happens with `CHECK_DOCS_ONLY=1` (the pre-commit hook sets it on
purpose) or when `node_modules` or `pnpm` is missing. It is not a pass for
a code change: install and run again. On a fresh clone pnpm 12 can also
install the lockfile by itself the first time the hook tests call
`pnpm exec`, so expect a long first run.

The rest of `.github/workflows/ci.yml` runs locally with one command:

    pnpm check:ci                # every mirrored CI step it can run here
    pnpm check:ci --list         # steps, prerequisites, CI-only checks
    pnpm check:ci --only e2e,s1  # a subset; --skip works the same way

It covers the docs checks (no dependencies needed), the hook tests and
`pnpm check`, the S1 export and bundle scan, the credential check, the
widget compose, export, exclusion and browser smokes for each profile, D1
parity and the workerd smoke, the Expo pin check and the dependency audit,
the Storybook and app a11y gates, E2E, the Vitest results page and visual
(compare only). `--only` also runs any earlier step a selected step needs
(a browser smoke needs its export). It runs every
step even after one fails and ends with a summary. A step whose
prerequisite is missing is listed as SKIPPED with the reason, and the last
line then reads `check:ci: OK with skipped steps (...)`; only a run where
every step ran ends with a bare `check:ci: OK`. `--strict` makes a skip
fail. Prerequisites: `pnpm install --frozen-lockfile`; Chromium for the
browser steps (`pnpm exec playwright install --with-deps chromium`); a
running Docker daemon for visual; network access for the pin check and
audit. It never installs browsers or updates baselines; never run
`pnpm visual:update` without an approved baseline change. Native builds and
credential-dependent deploys stay CI-only (`pnpm check:ci --list` names
them). `scripts/check-ci.test.ts` fails when ci.yml gains a step the
command does not mirror.

Pre-commit runs the docs checks plus trufflehog: `pre-commit install` once
per clone.

## Worktrees

Every task runs in its own worktree under `.worktrees/`:

    git worktree add .worktrees/<task-slug> -b <task-slug>

`.worktrees/` is gitignored; never commit it. One worktree per task, not per
junior — juniors work inside the task's worktree; a swarm agent gets its own
only when it would conflict. Work merges back through the PR review tiers
above. Remove the worktree after merge.

## State files

Machine-local, gitignored; rebuild rather than trust stale entries.

- `.state/harnesses.md` — which harnesses, models, and providers are currently
  available and the role each can play. Rebuild it from live CLI checks when
  something in it fails, and at least monthly: `free-models` for free-model
  candidates, `agy models`, `codex doctor`.
- `.state/goal.json` — the goal tracker: the goal, progress, phase states,
  and the work in flight (`now`). The `goal-progress` mod renders it as a
  band above the prompt; `.goal-tracker.json` (committed) turns the band on.
  Change it only with the `goal` CLI (`goal --help`); never edit the JSON.
  If `goal` is not installed, stop and ask the owner to install it; do not
  edit the JSON and do not report work done until the tracker shows it.
  - The goal and the phase list (titles, order) change only when the owner
    asks (`--owner-asked`).
  - Everything else must match reality at all times: phase states (`done`,
    `active`, `waiting-owner`, `blocked`, `todo`), `now` items
    (`building`, `review`, `waiting-owner`, `blocked`), and `progress`,
    which counts merged work only.
  - Update it when you start or finish a task, open or merge a PR, or hit a
    blocker, with one `goal log` line each.
  - Never report a task, PR or phase done (in chat, a PR comment or tsk)
    until the tracker shows it, in the same turn.
- `.state/goal.md` — the progress log, newest first (`goal log "<line>"`).

If the goal tracker has no real goal yet (says TBD), ask the user for the goal
once, record it, and proceed.

## Review tiers (all agents)

- **Hard PR**: production code paths, security, money, concurrency, data
  handling, auth, tenancy, secrets, deploy, billing, CI workflow files, or a
  wide/risky diff. Full review cycle (run by the orchestrator, see CLAUDE.md).
- **Non-hard PR**: docs, setup, config, scaffolding. Self-review; merge with
  `gh pr merge <n> --merge --delete-branch --match-head-commit <sha>`.
  Never on a hard PR, except under D-24 (auto-merge).
- **Governance files** (`AGENTS.md`, `CLAUDE.md`, `SPEC.md`, `REVIEW.md`,
  `docs/security/`, `planning/decisions.md`, `docs/adr/`, `.github/workflows/`,
  `.claude/`): a recorded owner approval before merge, except under D-24; stop-list files still need it.
- **Auto-merge** (standing owner approval, D-24): an agent may merge any PR
  based on `main`, including governance files and `.github/workflows`, open now
  or later, when all conditions hold at the exact head reviewed after approval:
  - Two senior reviewers from different model families (today Claude Opus and
    Codex gpt-6.2-sol) review in fresh sessions that wrote no commit on the PR.
    Each ends with `VERDICT: MERGE` at that head. Any push invalidates both.
    Either may veto with `NEEDS-HUMAN`.
  - CI is green on a run against current `main`, `mergeStateStatus` is CLEAN,
    and there are zero unresolved review threads.
  - A behaviour change has a test committed red first, with red and green runs
    quoted, per TDD above.
  - A hard PR runs the PR review cycle first: codex review, and the D-29
    Sakana review when its triggers fire.
  - Post the merge record as a PR comment per REVIEW.md. Never post an approval
    or an “Owner approval” comment on the owner's behalf.
  - **Stop list:** approval-list actions 1-6, 8, 10, 11 and 13; removing,
    skipping or weakening any check, gate, hook, required job, review step or
    test (items 7 and 12), including in `scripts/check.sh`,
    `.pre-commit-config*`, `.claude/settings*` and hooks, `CODEOWNERS` and
    branch protection; dependency or lockfile changes, including Dependabot
    PRs, except as D-25 item (b) allows; edits to `docs/security/APPROVAL-LIST.md`, D-24, ADR-0026 or this
    auto-merge section; and changing any decision status in
    `planning/decisions.md` or `docs/adr/`. New decisions may be proposed as
    `proposed`. Say which item applies and why, then wait for the owner.
  - **Also stops the merge** (part of D-24, not a separate veto): when the
    `pr-cycle` loop runs, any of its hard human-review gates (a RevEngine fit
    concern, an unresolved architecture decision, a `Won't fix:`/`Deferred:`
    trade-off, 5 rounds without converging, a failed or skipped RevEngine run,
    or a human `CHANGES_REQUESTED`).
  - **Deadlock (D-29):** see D-29(c); the merge record names the third senior.
  - **Precedence:** D-24 overrides any older or narrower merge rule in
    feature intents, specs and plans, READMEs, guides and skills. Where they
    conflict, D-24 and this section win. Approvals that are not merge gates
    (for example accepting a new visual baseline) still apply.
  - **D-25 (approved, owner, 2026-12-12):** senior-agreement decisions are in D-25 and
    ADR-0027. Two seniors who meet the D-24 conditions
    above may settle the questions listed there without the owner. D-25
    applies when all D-24 conditions hold except the single rule each item
    lifts: (b) lifts only the stop-list entry "dependency or lockfile
    changes, including Dependabot PRs", and every other D-24 condition and
    stop-list entry still applies; (c) lifts only the red-first evidence
    condition, and only for work already merged to main, while any new
    behavior change still needs a red test first; (d) allows dismissing a
    code-scanning alert only as a false positive with written evidence
    that the flagged code cannot be exploited or is not a real secret,
    and a real secret or real vulnerability is never dismissed, including
    in test code (a real secret goes to the owner, item 2). Human-only
    items in D-25 still stop the work, go to `docs/human-todo.md`, and
    need the owner.
- Review passes and severity are defined in [REVIEW.md](REVIEW.md).

## Task tracking

Track this repo's tasks on the tsk board under the `guia.la` project (this
repo's path). Keep the goal tracker (`.state/goal.json`) in sync with the active task.

## Project records

- Platform spec, non-goals and vocabulary: [SPEC.md](SPEC.md).
- Actions that always need a human: [docs/security/APPROVAL-LIST.md](docs/security/APPROVAL-LIST.md). Stop and ask before any of them.
- Autonomy defaults: without asking, an agent may read anything in scope, edit files in its task worktree, run local builds and tests, open PRs, and merge PRs per the review tiers above. Approval-list actions need a recorded owner yes, including the standing D-24 exceptions: an owner comment or approval on the GitHub PR or issue, or an entry in `planning/decisions.md`.
- Decisions: [planning/decisions.md](planning/decisions.md) is the register; [docs/adr/](docs/adr/) mirrors it. Copy statuses verbatim; never upgrade one.
- Evidence: every PR fills [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md) per [docs/evidence/PR-EVIDENCE.md](docs/evidence/PR-EVIDENCE.md). Never write "passed", "works" or "verified" unless a run exists; quote its output, with secrets and personal data redacted.
- Handoffs: [docs/evidence/HANDOFF-STATE.md](docs/evidence/HANDOFF-STATE.md). Terms: [docs/glossary.md](docs/glossary.md).
- Phases: [docs/roadmap.md](docs/roadmap.md); tasks live in `planning/src/phases/phase-NN.md`. Code is MIT ([LICENSE](LICENSE)).

## Global config

Machine-wide harness rules live in `~/.claude/CLAUDE.md`; this file never
repeats them.
