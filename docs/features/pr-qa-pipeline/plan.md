# Plan: per-PR QA pipeline

- **Spec:** [spec.md](spec.md) · **Intent:** [intent.md](intent.md)

## Order of work

One PR per step, each based on `main`, each test-first (D-15: commit the
failing test, quote the red and green runs in the PR). Steps 1 and 2 can run
in parallel; every later step needs the one before it merged.

**First round (refreshed 2026-12-26): steps 1 to 3 only.** The cotiju.app
launch comes first. Steps 1 to 3 cost nothing, touch no native build path
(`NATIVE_PATH_PATTERNS` in `tools/native-trigger/decide.mjs`), and serve each UI
PR's Storybook at `/storybook/` on its preview host
(`pr-<n>-guia-la-preview.mangadl.workers.dev/storybook/`); the PR comment
that posts the link comes with step 4. Steps 4 to 8 start after the launch, at the
owner's word.

| Step | PR | Requirements | Files that change | Needs from the owner |
| --- | --- | --- | --- | --- |
| 0 | Merge #131 (comment tool) and #130 (provenance tool), then their wiring PR | QA-R10 base | `tools/web-preview/*`, `web-preview.yml` | Review and merge; workflow approval |
| 1 | Track classifier | QA-R1, QA-R2 | `tools/qa-track/` (tool, `tracks.json`, tests) | None |
| 2 | Storybook in the preview and changed stories | QA-R3, QA-R4 | `web-preview.yml` build job, `tools/qa-stories/`, bundle-scan and credential-check coverage tests | Workflow approval |
| 3 | Preview smoke e2e | QA-R5 | `playwright.preview.config.ts`, `apps/app/e2e-preview/`, `web-preview.yml` `preview-smoke` job | Workflow approval |
| 4 | QA section in the sticky comment | QA-R10 | `tools/web-preview/pr-comment.mjs` and tests | None |
| 5 | Model checker, report only | QA-R6, QA-R7, QA-R14 | `tools/qa-model/` (capture, prompt, schema, tests), `qa.yml` checker job | Workflow approval; set `QA_MODEL_ENABLED` when ready |
| 6 | Owner commands and `Human QA` status | QA-R11, QA-R12 | `qa.yml` command job, `tools/qa-model/commands.mjs` | Workflow approval |
| 7 | Model fixer and loop bounds | QA-R8, QA-R9, QA-R14 | `tools/qa-model/validate-patch.mjs`, `rounds.mjs`, `qa.yml` fix, check and push jobs | Workflow approval; create `QA_FIXER_TOKEN`; set `QA_FIXER_ENABLED` |
| 8 | UI and API e2e with the local site | QA-R13 | extend `tools/launch/` and `apps/app/e2e/`, `ci.yml` `e2e-api` job | Workflow approval |
| 9 | Hosted API preview (not in this build) | spec Design, last bullet | spike doc under `docs/spikes/` first | Approval items 3 and 11, Cloudflare token scope |

After step 5, run the checker report-only on at least three real UI PRs (the
phase 08 widget screens are good candidates) and record false positives in
the PR before step 7 turns on fixing.

## Tests that prove it

- **Step 1:** table tests for every path class in `tracks.json`, mixed PRs,
  unreadable base (→ `ui-api`), each label, `qa:skip` added by a non-admin
  (ignored).
- **Step 2:** a fixture `index.json` and diff mapping to the expected story
  ids; one-level import resolution; fallback when `index.json` is missing; a
  workflow test (like `tools/web-preview/workflow.test.ts`) asserting the
  Storybook copy happens before the stamp, scan and upload steps; bundle scan
  run over a dist that contains `storybook/`.
- **Step 3:** the smoke spec fails against a dist whose `live-commit.json`
  names another commit, and against a page that throws (red first, using
  `tools/story-server` locally).
- **Step 4:** render tests for each stage status, deep links, missing
  checklist, oversized or hostile model text (escaped and capped), unchanged
  state skips the write.
- **Step 5:** schema validation of good and bad findings files; capture plan
  (which stories, sizes, presets, modes, locales) from a fixture; a workflow
  test that the model step has no GitHub token and the post step has no model
  token.
- **Step 6:** command parsing (`/qa pass`, `/qa pass <sha>`,
  `/qa fail notes`, other text, second line ignored), non-admin ignored, a
  bare pass is refused with a reply, a pass whose SHA is no longer the head
  is refused with a reply, push resets to pending.
- **Step 7:** patch validator rejects each forbidden path, an edited test
  assertion and an oversized patch, and accepts an added test; round counter
  from the pipeline's own round and reset statuses, ignoring a hand-written
  `QA-Fix-Round` trailer; the intent record is written before the push; a
  pushed SHA with a missing round status is recovered before the next push,
  an unpushed intent is marked abandoned, and an unreadable record blocks the
  push;
  the command and push jobs share one concurrency group; each stop rule.
- **Step 8:** API e2e red against an API missing a route the journey calls;
  seeding is deterministic (same rows twice).
- Every step: `./scripts/check.sh` ends with `check: OK`, quoted in the PR.

## Risks and the riskiest step

- **Step 7 is the riskiest:** it pushes model-written code. Mitigations are
  the validator, `pnpm check` in a separate tokenless job, the token living
  only in a push job that runs no PR code, the kill switch, and running steps
  5 and 6 for a while first.
- Model text in a PR comment could carry links or instructions. Render it
  only inside a fenced block, capped in length, with URLs stripped except the
  preview host.
- Storybook adds files to the Workers asset upload; check the asset count and
  size against the Workers Free limits in step 2 and record the numbers.
- Plan quota: the checker runs on the owner's plan. Cap runs per PR per day
  (default 6) in step 5.
- Flaky screenshots (fonts, animation): reuse the pinned Playwright image and
  settings from `scripts/visual.sh`.

## Rejected options

- **Giving the model a live browser:** harder to bound and audit;
  deterministic capture gives the same evidence.
- **One model session that both checks and fixes:** the factory spec and
  REVIEW.md both forbid a reviewer editing what it reviews.
- **Chromatic or another hosted Storybook service:** adds an account and a
  paid tier risk (D-08); the existing preview Worker already serves static
  files.
- **A shared staging API for every PR:** PRs that change migrations would
  break each other; per-PR databases or the local site avoid that.
- **Putting the loop in `transistir/factory-runtime` now:** the factory does
  not run on guia-la yet; `qa.yml` is the bridge and is switched off when it
  does.
