# Intent: per-PR QA pipeline

- **Problem:** The owner is the only human reviewer and is asked to look at
  PRs before machines have finished with them. Each PR already gets a static
  web preview (`.github/workflows/web-preview.yml`), but the link sits in a job
  log, Storybook is built in CI and thrown away, no model looks at the running
  UI, nothing fixes findings automatically, and there is no preview with an API
  behind it.
- **Outcome:** Every PR goes through the same three stages, in this order:
  1. automated tests and e2e, including e2e against the deployed preview of
     the exact head commit;
  2. a model checker that looks at the running preview and reports findings,
     and a separate model fixer that fixes credible findings, at most 3 rounds;
  3. the owner, asked once per head commit through one sticky PR comment with
     Storybook deep links, app preview links and a short checklist, who answers
     `/qa pass <sha>` or `/qa fail <notes>`.
  UI-only PRs get Storybook and the app preview. UI and API PRs also get e2e
  with a real API and seeded database (first in CI with the launch's local
  site, later a hosted
  per-PR API preview). API-only PRs get e2e and the existing code reviewers, with no model UI
  check and no human UI step.
- **Affected users and systems:** the owner (human QA); agents that author PRs
  (Claude threads, Codex, Antigravity, later the Transistir factory); GitHub
  Actions; the `guia-la-preview` Cloudflare Worker; `tools/web-preview`;
  Storybook (`apps/storybook`); the e2e suites; later the launch tooling in
  `tools/launch/` (one Worker for the site and the API) and D1.
- **Constraints:**
  - D-08 free tiers only. No paid plan. Model runs use the owner's existing
    plan token (`CLAUDE_CODE_OAUTH_TOKEN`, already used by `review.yml`) behind
    an off-by-default switch.
  - Approval list items 3 (auth), 5 (spending), 9 (governance and
    `.github/workflows/`), 11 (deploys and cloud resources) and 12 (never
    weaken a test). Workflow edits need the owner's recorded approval before
    merge; D-24 covers them only within its stop list.
  - D-24 auto-merge: making `Human QA` a merge condition changes D-24 and is
    an owner decision, not part of the build.
  - No real or legacy data in any preview (approval list item 8). Fixtures
    only.
  - Same trust model as `web-preview.yml`: PR code never runs in a job that
    holds a deploy token or a push token; same-repo PRs only; never
    Dependabot.
  - The Transistir factory spec (`luandro/software-factory`,
    `spec/08-review-loop.md`) already defines the review loop (independent
    reviewer, repair limit 3, R3 human QA checklist). This repo owns the
    environment and signals; the loop moves to `transistir/factory-runtime`
    when the factory runs on guia-la.
- **Defaults chosen for the design's open questions** (the owner can change
  them in review of this PR):
  1. The model checker runs in Actions on the existing plan token, behind the
     repository variable `QA_MODEL_ENABLED` (off until the owner sets it).
  2. `Human QA` is a commit status recorded on every UI-track PR. Making it
     required is the owner's D-24 and branch-rule change.
  3. Three fix rounds per PR.
  4. Admin screens are checked only in the local-site e2e until a preview Access
     application exists.
  5. An owner `/qa fail` starts a fresh count of three rounds.
- **Launch first (refreshed 2026-12-26):** the launch on cotiju.app comes
  before this pipeline. The first build round is plan steps 1 to 3 only: they
  cost nothing, start no Expo build and serve each UI PR's Storybook at
  `/storybook/` on its preview host during launch work. The PR comment that
  posts that link comes with step 4. Steps 4 to 8 wait until after the launch.
- **Open questions:**
  - How many D1 databases the Workers Free plan allows, and whether a Worker
    preview version can bind its own D1 database (decides the hosted API
    preview shape; spike before step 9 of the plan).
  - Whether factory PRs will come from a fork; `web-preview.yml` skips fork
    PRs today.
- **Design doc:** shared with the owner in chat on 2026-12-21 ("guía.la per-PR
  QA pipeline design"); he chose to hand the build to Antigravity. This folder
  is the repository copy, and review of this PR is his review of the intent.
