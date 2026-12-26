# Spec: per-PR QA pipeline

- **Intent:** [intent.md](intent.md)

## Requirements

Numbered so PRs and tests can cite them (`QA-R3`).

- **QA-R1 Track.** Every PR event computes one track from its changed paths:
  `ui-api`, `ui`, `api` or `none`. If the base cannot be fetched or diffed,
  the track is `ui-api` (fail safe, like the `Changed paths` step in
  `ci.yml`).
- **QA-R2 Track override.** Labels `qa:ui`, `qa:full` (= `ui-api`) and
  `qa:skip` override the computed track. On a PR whose paths give `ui` or
  `ui-api`, `qa:skip` counts only when the label was added by a user with
  `admin` permission, read from the issue's timeline `labeled` event.
- **QA-R3 Storybook in the preview.** For tracks `ui` and `ui-api`, the web
  preview serves the PR's Storybook build at `/storybook/` on the same preview
  host. The bundle scan and the credential check cover it.
- **QA-R4 Changed stories.** The pipeline lists the Storybook story ids
  affected by the PR: every story in a changed `*.stories.tsx` file, plus
  every story whose story file imports, directly or through one level of
  relative import, a changed source file. When the list cannot be computed,
  it falls back to the Storybook root link and says so.
- **QA-R5 Preview smoke e2e.** After a successful deploy, a Playwright run
  against the live preview URL checks: the served commit (`live-commit.json`)
  equals the PR head; the routes in `tools/visual-check/page-targets.mjs` and
  each changed story's iframe load with HTTP 200; no uncaught page error or
  console error. It runs without any secret.
- **QA-R6 Model checker (report only).** For tracks `ui` and `ui-api`, after
  QA-R5 is green and when `vars.QA_MODEL_ENABLED == 'true'`, a checker:
  1. captures screenshots deterministically with Playwright (the model gets
     no browser): each changed story at 390 x 844 and 768 x 1024, for each
     `themePreset` and both `themeMode` values in
     `apps/storybook/.storybook/preview.tsx`; and each changed app route at
     390 x 844 in every shipped locale;
  2. gives the model the screenshots, the diff, the a11y and visual job
     results, and the feature's `spec.md` and `plan.md` when the PR names
     one, and nothing else;
  3. receives findings as JSON matching `tools/qa-model/findings.schema.json`:
     `id`, `target` (story id or route), `kind` (layout, i18n, a11y,
     behaviour, api-mismatch), `severity` (credible or advice), `evidence`
     (screenshot file and a sentence), `fix_hint`;
  4. also returns a checklist of 3 to 6 steps for the owner, each with the
     link it applies to.
  The model step holds the model token and no GitHub token; posting holds the
  GitHub token and no model token (the `review.yml` pattern).
- **QA-R7 Credibility.** A finding is credible when its evidence screenshot
  shows it or it contradicts an acceptance criterion in the named `spec.md`.
  Advice never blocks and never reaches the fixer.
- **QA-R8 Model fixer.** When `vars.QA_FIXER_ENABLED == 'true'` and credible
  findings are open, the fix runs as three separate jobs, so PR code and model
  output never share a runner with the push token (the `web-preview.yml`
  build and deploy split):
  1. **Fix job (no token besides the model token):** checks out the PR head,
     runs the fixer session, and uploads only the resulting patch and the
     head SHA it started from as an artifact.
  2. **Check job (no token):** fresh checkout of the same head, applies the
     patch, runs `pnpm check`, and uploads a pass or fail result.
  3. **Push job (holds `QA_FIXER_TOKEN`, runs no PR code):** checks out the
     default branch for its tooling, treats the downloaded patch and check
     result as data, and pushes only when all of these hold:
     - the check result is a pass for that patch and that head SHA, and the
       PR head is still that SHA;
     - the trusted validator from the default branch accepts the patch: it
       touches none of `.github/`, `AGENTS.md`, `CLAUDE.md`, `SPEC.md`,
       `REVIEW.md`, `docs/security/`, `planning/decisions.md`, `docs/adr/`,
       `.claude/`, `pnpm-lock.yaml`, any `package.json`, visual baselines
       (`**/__screenshots__/**`), and modifies or deletes no existing test
       assertion (added tests are allowed);
     - the patch is at most 400 changed lines.
     It applies the patch with `git apply` in a fresh clone of the PR head
     with hooks disabled and no install or build step, commits with the
     trailer `QA-Fix-Round: <n>`, and pushes with `QA_FIXER_TOKEN` (a token
     whose pushes trigger CI).
  The fixer never runs when the PR itself changes `.github/` or a governance
  file; those go straight to the owner.
- **QA-R9 Loop bounds.** Rounds are counted only from records the pipeline
  writes itself, never from commit text: each successful fixer push sets a
  commit status `QA fix round <n>` on the commit it pushed, and each accepted
  owner `/qa fail` sets a `QA round reset` status on the head it named. The
  count is the number of fixer-push records after the newest reset (or since
  the PR opened). The `QA-Fix-Round` trailer is for people reading history
  only.
  - **Record before push:** before it pushes, the push job writes a durable
    intent record: a PR comment, `qa-fixer-intent <round> <sha>`, naming the
    round and the commit SHA it is about to push. Only comments written by the
    workflow's own GitHub Actions identity count, so a person or another bot
    cannot forge one. Only
    after that comment exists does it push, and only after the push does it
    set the `QA fix round <n>` status.
  - **Fail-closed recovery:** before any new fixer push, the push job
    reconciles every intent record that has no matching round status. An
    intent SHA that is now in the PR's history counts as a round and gets its
    status written; an intent SHA that is not in the history is marked
    `abandoned` by editing that comment and does not count. If any intent
    record cannot be read, matched or written, nothing is pushed and the QA
    comment says the loop is waiting for the owner.
  - **Serialization:** the owner-command job and the fixer push job share
    one concurrency group per PR (`qa-loop-<pr>`, never cancelled in
    progress), so a reset and a push never run at the same time. The push
    job computes the round number after it gets that group and before it
    pushes.
  The loop stops, and hands over to the owner with the open findings, when:
  3 rounds are used; a finding with the same `target` and `kind` comes back
  after a round that claimed to fix it; the credible count does not go down
  between two rounds; or a checker run exceeds 20 minutes or a fixer run 30
  minutes.
- **QA-R10 Sticky QA comment.** The PR comment from PR 04-3 (#131) gains a QA
  section, rendered from observed state only (as #131 does): track; stage
  status ("Waiting on checks", "Model checking", "Model fixing, round n of 3",
  "Ready for your QA", "Model stopped after 3 rounds, k issues open",
  "QA passed", "QA failed"); Storybook root and one deep link per changed story
  (`/storybook/?path=/story/<id>`); app preview deep links per destination;
  the checklist; advice findings; the served commit. It never holds a secret,
  a token or free model text outside a fenced, length-capped block.
- **QA-R11 Owner commands.** A comment whose first line is `/qa pass <sha>` or
  `/qa fail <notes>` from a user with `admin` permission on a same-repo PR:
  - `pass <sha>` names the short commit SHA the QA comment showed as served.
    It sets commit status `Human QA` = success only when that SHA is still the
    PR head; otherwise the job replies that the head moved and asks the owner
    to look again. A bare `pass` with no SHA is refused with a reply asking
    for the SHA from the QA comment, so a pass always names the reviewed
    commit;
  - `fail` sets it to failure, records the notes as credible findings with
    kind `owner`, resets the round count to zero so up to three new rounds
    may run (intent.md, default 5), and starts the fixer when enabled.
  Anyone else's command is ignored with a notice in the job log.
- **QA-R12 Reset on push.** A new head commit on a `ui` or `ui-api` PR sets
  `Human QA` = pending on that commit.
- **QA-R13 UI and API e2e with the local site.** For tracks `ui-api` and
  `api`, CI runs the PR's site and API together with `pnpm launch:local`
  (`tools/launch/local-site.ts`: one Worker under `wrangler dev`, the
  migrations and the checked content load that go online, no Cloudflare
  account), as `apps/app/e2e/launch-site.spec.ts` already does, and runs the
  app and API e2e journeys against that origin. The app reads its API address
  through `apiBaseUrlFor` (`apps/app/src/config/runtime.ts`). Extend the
  launch tooling where needed; do not build a second harness.
- **QA-R14 Kill switches.** `QA_MODEL_ENABLED` and `QA_FIXER_ENABLED` are
  repository variables, off by default. Off means the stage is skipped and the
  comment says "Model check off". No other part depends on them.

## Design

```
pull_request ──► qa-track (classify) ──► ci.yml (Fast gate, e2e, a11y, visual)
                      │
                      └─► web-preview.yml: build (+ Storybook) ─► deploy ─► preview-smoke (QA-R5)
                                                                     │
                 qa.yml (workflow_run / pull_request) ◄──────────────┘
                   checker (QA-R6) ─► credible? ─► fixer (QA-R8) ─► push ─► loop
                         │ clean or stopped
                         ▼
                 sticky QA comment (QA-R10) ─► owner /qa pass|fail (QA-R11) ─► Human QA status
```

- **New tools** (Node, `node:` imports only where they hold a token, unit
  tested with vitest like `tools/web-preview`):
  - `tools/qa-track/` classifier (QA-R1, QA-R2). Path lists live in one
    config file, `tools/qa-track/tracks.json`, so the factory can read them
    as repository profile data later.
  - `tools/qa-stories/` changed-story mapper (QA-R4), reading
    `apps/storybook/dist/index.json`.
  - `tools/qa-model/` capture script, model prompt, findings schema, round
    counter and patch validator (QA-R6 to QA-R9).
  - No new API harness: QA-R13 reuses `tools/launch/` (`launch:local`).
- **Workflows:**
  - `web-preview.yml`: build job also runs `pnpm storybook:build` and copies
    `apps/storybook/dist` to `apps/app/dist/storybook/` before the stamp,
    scan and upload steps (QA-R3); new `preview-smoke` job after deploy,
    checking out the PR head with no secrets (QA-R5).
  - new `qa.yml`: checker and fixer jobs (QA-R6 to QA-R9), owner commands
    and the status (QA-R11, QA-R12). Same guards as `web-preview.yml`:
    same-repo PRs, not Dependabot, author with write access.
  - the sticky comment job from #131's wiring PR renders the QA section
    (QA-R10).
  - `ci.yml`: new `e2e-api` job for tracks `ui-api` and `api` (QA-R13).
- **Model invocation:** Claude Code headless in a container with no network
  except the model endpoint, no tools, read-only inputs mounted, JSON output
  file, as `review.yml` runs RevEngine. Model and effort come from
  `vars.QA_MODEL` and `vars.QA_EFFORT` with defaults in the workflow.
- **Hosted API preview (later, not in this build):** a per-PR copy of the
  launch Worker (site and API in one, built from `tools/launch/worker-config.ts`)
  plus a per-PR D1 `guia-la-pr-<n>` seeded with the checked content load,
  created on deploy and deleted on close and by the daily sweep; no R2; admin
  routes behind Access. Needs owner approval items 3 and 11
  and the spike in the intent's open questions.

## i18n

No new user-facing app strings. PR comments and job logs are English
developer text (not shipped to visitors). The checker's locale screenshots
use the six required locales (D-14).

## Flags

- `Human QA` as a merge condition changes D-24 (owner decision); this spec
  only records the status.
- The fixer pushes commits the PR author did not write. AGENTS.md says the
  authoring agent never approves its own PR; the fixer is a separate session
  and its commits are reviewed by the normal review tiers, so this does not
  contradict D-24, but the owner should confirm.
- Factory spec part 17 wants factory PRs from a fork with Actions off;
  `web-preview.yml` deploys only same-repo PRs. Not solved here (intent open
  question).
