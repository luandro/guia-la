# Human to-do

Last reconciled with GitHub: 2026-12-22.

Items only the owner can do. Agents add rows here and keep working; they do not
wait. Check a row off when done and note the date. The
[approval list](security/APPROVAL-LIST.md) says what counts as the owner's yes.

## Open now, in order

This is the full list of open owner items. The sections below hold the detail
and the history. When an item closes, check it off here and in its section.

Most urgent, it holds finished work:

- [x] **0. Let finished PRs merge while the visual job is red.** Answered in chat
      on 2026-12-31 and quoted on
      [#282](https://github.com/luandro/guia-la/pull/282): agents may merge a PR
      when the only failed check is the non-required "Visual baselines" job and it
      fails on the same screens as `main`. Every other D-24 condition still
      applies. The missing images are still item 5.

Quick decisions, each a comment or a click:

- [x] **1. Merge [#134](https://github.com/luandro/guia-la/pull/134) (D-29).**
      It replaces the OhMyBug review step with a Sakana review and lets a third
      senior settle a deadlock. It edits stop-list files, so an agent cannot
      merge it. (merged 2026-12-25, aff29b9d)
      Unblocks: agents stop needing `SKIP_BUGHUNT=1`.
- [ ] **2. Make the Fast gate a required check.** GitHub, Settings, Branches,
      `main`, required status checks: add "Fast gate". Today only "Secret scan
      (trufflehog)" and "Docs checks" are required, so a PR with failing tests
      can still be merged. Unblocks: the Phase 04 exit gate.
- [ ] **3. Set D-28 and ADR-0030 to approved** (suggested edits for published
      places). You decided the content on
      [#75](https://github.com/luandro/guia-la/pull/75#issuecomment-7819063475);
      only the status is left, and agents may not change a decision status.
      Unblocks: units SE-1 to SE-4 and Phase 09 unit 09-0s.
- [ ] **4. Review the defaults in
      [#177](https://github.com/luandro/guia-la/pull/177)** (QA pipeline for
      every PR), in its `intent.md`: model checker off until you set
      `QA_MODEL_ENABLED`, "Human QA" recorded but not required, three fix
      rounds, admin screens checked only in CI, `/qa fail` restarts the count.
      Later steps need your yes for the workflow and a `QA_FIXER_TOKEN` secret.
- [ ] **5. Look at the visual baselines.** D-25 leaves visual approval to you.
      - The redesign left the pictures on `main` out of date, so the
        non-required "Visual baselines" job fails there on 126 screens. One PR,
        from the branch `visual-baselines`, replaces 120 pictures and adds the 6
        missing ones, which covers every picture listed here before.
      - Look at the old and new pictures side by side in
        [the sheets](evidence/2027-01/visual-baselines/README.md), then approve
        them on that PR, or name the ones that are wrong.
- [ ] **6. Review the red/green evidence of
      [#56](https://github.com/luandro/guia-la/pull/56)**
      (`docs/quality/red-green-demo.md`). Unblocks: the Phase 05 exit gate.

Security, owner only:

- [ ] **7. Revoke the possibly leaked `gho_` GitHub token** (GitHub, Settings,
      Applications).
- [ ] **8. Rotate the legacy WorldTides and StormGlass keys** (D-12, board task
      T297), or record a deferral. Needed before the Phase 09 export.

Accounts and spending:

- [ ] **9. Cloudflare staging** (items 2, 5 and 11): D1, R2 (needs a payment
      method on the account), an Access application with an 8 h session, the
      deploy token and the first deploy. This isn't the test site
      `guia-la-test`, which is already online (D-30, D-33). Unblocks: media, console, rebuild hook
      and remote backups in Phase 07, and all Phase 09 staging work. This is the
      largest blocker. Steps are under Phase 07 below.
- [ ] **10. Check the guia.la domain.**
- [ ] **11. Expo builds for December:** 12 of 15 Android and 11 of 15 iOS are
      used ([#178](https://github.com/luandro/guia-la/issues/178)). Nothing to
      buy. Do not add the `native` label or dispatch a build before January
      unless you accept using the rest. The S6 phone test (Phase 08) needs one.

People and content, can start any time (Phase 09 below has the detail):

- [ ] **12. Choose the Cotijuba local editor and a backup.**
- [ ] **13. Start the source checks** for boat times and place coordinates.
- [ ] **14. Decide content licensing** (D-11, item 9). Terms for new content were
      approved on 2026-12-26; what is left is the rulings on legacy content, which
      come with Phase 09.
- [ ] **15. Approve the withdrawal policy, the privacy notice text and the pilot
      research terms** (item 13).
- [ ] **16. Pick who may publish imported Places** (options a, b or c).

Later, each waits on something above:

- [ ] **17. S6 phone test** of the offline map (Phase 08), after a build slot is
      free.
- [x] **18. Weather card:** the owner approved D-32 (Open-Meteo) on
      2026-12-30 ([the decision register](../planning/decisions.md)), so the
      weather feature replaces the tides page's old unavailable-only card and
      no separate acceptance of that card is needed (the condition in
      [docs/spikes/08-upstream-providers.md](spikes/08-upstream-providers.md)).
      This does not settle broader Phase 08 acceptance.
- [ ] **19. Release-candidate phone checks,** including one real `tel:` call to
      a test number you approve (Phase 08).
- [ ] **20. Cost data** (07-12, items 3 and 13): decide whether to store cost
      counters and whether a platform-wide view gets its own role.
- [ ] **21. Quarterly restore drill** with you as witness, after staging exists.
- [ ] **22. Legacy export** (items 2 and 8), after items 8 and 14.

No longer owner items: D-25(c) lets two seniors settle the test-first and
test-expectation exceptions on merged work (#52, #54, #64, #67 and #69). Agents
will record the result here.

## Owner closeout (answered 2026-12-08)

Owner answers given to the orchestrator in the 2026-12-08 closeout session are
recorded in `planning/decisions.md`. PR #80 merged 2026-12-11 with D-09, D-17,
D-19, D-20 and D-21. PR #81 merged 2026-12-11 with the CI gates in
`.github/workflows/ci.yml` and `.github/workflows/scheduled.yml`. The rows below
are what is still left for the owner to do.

- [x] Approve the two new governance PRs, CI gates and decisions, with a comment
      naming each approved head SHA. (done: owner approval comments on #80 at
      492b23b and on #81 at 5ffec3a and 9f5f9f0; decisions in `planning/decisions.md`)

## Phase 05 PRs waiting on the owner

- [x] #51: approve the 3 new visual baseline PNGs (root, list, detail pages).
      (done 2026-12-17, [#112 comment](https://github.com/luandro/guia-la/pull/112#issuecomment-7819064931):
      "I looked at the three page baselines and approve them: root.png and
      en-place-detail.png as merged in #51, and en-places-list.png as updated in
      this PR at head 9621c77d5e49a088755c69d534a4e0a07bcab43b." #51 merged
      2026-12-11; #112 merged 2026-12-17.)
- [x] #52: approve the quality-budgets and flaky-test protocol. (done 2026-12-17,
      [#52 comment](https://github.com/luandro/guia-la/pull/52#issuecomment-7819061989); see "Owner approvals of
      2026-12-17" below. #52 merged 2026-12-11. The owner wrote that the job
      table and measurements in `docs/quality/budgets.md` "are to be updated";
      that update is not done by this record.)
- [x] #54: governance approval; post the exact comment
      `gitleaks-config-approved dd5aef6c325f6726d69e0f0410444547f3595b04`; enable
      the Dependency graph (Settings, Code security) so Dependency review stops
      failing with `Forbidden`. (done 2026-12-11, #54)
- [x] #55: governance approval; decide whether fork PRs upload the test-report
      artifact. (done 2026-12-11, #55. Owner approval on the PR chose upload on
      fork PRs too, with 7 day retention.)
- [ ] #56: review the red/green evidence. #56 merged 2026-12-11 under D-24. No
      owner review is recorded on the PR (checked 2026-12-17). `docs/quality/red-green-demo.md` still
      marks the CI gitleaks demo pending after #54.

## Owner approvals of 2026-12-17

Quoted from the owner's comments. Each approval covers only what it says.

- [#52 comment](https://github.com/luandro/guia-la/pull/52#issuecomment-7819061989), "Owner approval (decisions 2026-12-17)":
  - Quality budgets: "I approve the Fast gate target of under 10 minutes and the
    coverage by failure class in docs/quality/budgets.md. Its job table and
    measurements are to be updated."
  - Flaky-test protocol: "I approve docs/quality/flaky-protocol.md with two
    stricter rules: a quarantine lasts at most 7 calendar days counting both
    ends, and a failing test may never be turned into a TODO."
  - Native end-to-end tests: "I authorize the $0 prototype, option B: build on
    the GitHub runner, Android emulator, one Maestro flow run 20 times. It stays
    non-required on pull requests. No paid plan."
  - Real-device list for release candidates: "I approve the three checks, on a
    low-end Android phone, plus: install the release candidate itself,
    Portuguese and one language switch, a shared link that opens the right
    place, first launch offline and recovery, and slow connectivity. Checks for
    features that do not exist yet are marked not applicable, never passed."
- [#75 comment](https://github.com/luandro/guia-la/pull/75#issuecomment-7819062653), item 13: "I approve storing
  places.created_by as editor_roles.id, for the ownership rule only. Role ids are
  never reused, ownership never moves by itself when an email is added again,
  and places without an owner are managed by an admin."
- [#75 comment](https://github.com/luandro/guia-la/pull/75#issuecomment-7819063475), items 3 and 13: the audit log
  stores the pseudonymous editor_roles.id, "never the email or a hash of it",
  rows kept 24 months (D-17), "and the job that deletes older rows must work
  before real editors use the system". Published places: "edits work like
  'Suggest an edit' on Google Maps. The creator of a place and the admins of its
  destination edit it directly. Any other editor of that destination sends a
  suggestion, and the public page changes only when the creator or an admin
  accepts it. A suggestion stores the role id of its author and of the person
  who decided it, and is deleted 24 months after it was sent. This covers
  signed-in editors only. Suggestions from visitors would be a separate
  decision."
- [#72 comment](https://github.com/luandro/guia-la/pull/72#issuecomment-7819064184), item 7: "I approve the
  db-boundary lint exception for readAccessConfig as built: in the Worker entry,
  env may be its single direct argument, for the named import from
  ./auth/access-config only."
- [#112 comment](https://github.com/luandro/guia-la/pull/112#issuecomment-7819064931), visual baselines: "root.png
  and en-place-detail.png as merged in #51, and en-places-list.png as updated in
  this PR at head 9621c77d5e49a088755c69d534a4e0a07bcab43b. The agent may merge
  this PR once both seniors say MERGE and CI is green."
- [#120 comment](https://github.com/luandro/guia-la/pull/120#issuecomment-7824812101), item 13: "the agent may merge
  this PR once both seniors say MERGE at its head and CI is green." (#120
  merged later.)

Dependency graph: `gh api repos/luandro/guia-la/dependency-graph/sbom` exits 0
on 2026-12-17, so the setting is on (see the #54 row above).

## Merge checklist (2026-12-07)

Agent reviews ran on every open PR on 2026-12-07: bot threads answered and
resolved, then senior delta reviews (Claude Opus 5.5 and gpt-6.2-sol). The
agent never posts approvals for you. Merge order is fixed by the stacks.

Phase 05 (independent, base `main`):

- [ ] #51, #52, #55 and #56 merged 2026-12-11. #52 and #54 have no recorded
      test-first order for their first commit. Fixing it needs a force-push.
      Approve the exception on the PR or ask for a rewrite. No owner approval of
      the #52 or #54 test-first exception is recorded.
- [x] #54 — also the gitleaks comment and the Dependency graph setting (above). (done 2026-12-11, #54)

Phase 07 stack (merge in this order; each base is the previous branch):

- [x] #60 (07-0a), #61 (07-0b), #62 (07-1a), #63 (07-1b), #64 (07-2), #65 (07-3),
      #66 (07-4a), #67 (07-4b), #68 (07-4c) and #69 (07-4d) merged 2026-12-10 to
      2026-12-11.
- [ ] #67: a test expectation changed. The in-horizon boat fixture now expects
      `nextServiceDate: null` (was `"2026-12-20"`), because day 14 falls inside
      the 14-day listing horizon (plan.md). Approval-list item 12: approve or
      reject on the PR. #67 merged 2026-12-11. The owner approval on the PR
      approves the merge. It does not record the item 12 decision.
- [ ] #69: the ReDoS regression test (2663a64) came after the fix (044b872).
      Approve the test-first exception. #69 merged 2026-12-11. The owner
      approval on the PR approves the merge. It does not mention this exception.
      CodeQL alert 16 is dismissed as a false positive (checked 2026-12-22).
- [ ] #64: the `.cjs` fixture case has no red-before-fix run (no bug to
      reproduce). Approve the exception. #64 merged 2026-12-11. The owner
      approval on the PR approves the merge. It does not record this test-first
      exception.

Instruction and workflow files (governance):

- [x] #70 goal tracker rules (`AGENTS.md`, `.claude/`) and #71 software-factory
      orchestration (`CLAUDE.md`) merged 2026-12-11 under D-24.
- [x] #58 setup-node 7.1.0 → 7.2.0 (workflow files; release notes summarized on the PR). (done 2026-12-11, #58)

## Decisions

- [x] Keep `pnpm deps:check` as a per-PR gate, or move it to a scheduled job. Expo
      patch releases broke it on every branch for three days. (done 2026-12-11,
      D-19 in `planning/decisions.md`; #81 in `.github/workflows/ci.yml` and
      `.github/workflows/scheduled.yml`. D-19 chose a daily run plus a run when a
      manifest or lockfile changes. Settled by #81, commit 3233b70: the per-PR
      run is path-filtered in `ci.yml` and main runs it daily in
      `scheduled.yml`. Checked 2026-12-17: the daily run has failed on Expo
      patch drift 4 times since 12-13 (latest run 50055973579); #119 fixes the
      current drift.)
- [x] D-13b (no visitor accounts): approved by the owner on 2026-12-08 (`planning/decisions.md`); the credential check serves it with D-13a. Evidence: #53, #81 (`ci.yml:159` runs `pnpm credentials:check`), #82.
- [x] Record in `planning/decisions.md`: negation suppression removed in the
      credential check (#53); #54 approval by head-SHA comment instead of a label.
      (done 2026-12-11, #80, D-20 in `planning/decisions.md`, approved by the owner 2026-12-08)
- [x] D-04 (Workers + Hono + D1 + R2): approved by the owner on 2026-12-08 (`planning/decisions.md`). The follow-up (staging Worker CPU p95, D1 Free limits) stays open under Phase 07 because it needs staging.

## Accounts, secrets and settings (Phase 04 and later)

- [x] `EXPO_TOKEN` and the EAS project link. (done 2026-12-15, #96: `@luandro/guiala`.
      `docs/pipeline/credentials.md` (lines 16, 19, 38) records the token as created 2026-12-12 and the EAS project as linked; do not run `eas init`. First Android EAS build submitted 2026-12-17 via workflow_dispatch run 50188244997 (EAS build e3367a0c-4d34-49f0-b16f-f3997bd0d71a); result pending on EAS.)
- [x] Cloudflare API token for Workers preview deploys only. (done 2026-12-16:
      account API token, Editor on the single Worker `guia-la-preview`, plus
      the `CLOUDFLARE_ACCOUNT_ID` repository variable. Phase 07 staging D1/R2
      still needs its own owner approvals below.)
- [x] Approve preview deploys. (done 2026-12-16, owner comment on #110)
- [x] Set `WEB_PREVIEW_ENABLED` to `true` (repository variable). (done
      2026-12-16.) When it is not `true`, the web preview build and deploy
      jobs skip; turning the switch off stops publishing, and previews
      of open PRs stay online until the PR closes. A deploy that
      already started can still publish, so check that none is queued or
      running. The remove job still
      deletes previews on PR close, and the sweep runs daily after
      merge even with the switch off; it is best effort, covers the
      last 14 days, and if it fails or is disabled for longer a preview
      can stay. Manual recovery, run by the owner:
      `cd tools/web-preview && pnpm exec wrangler preview delete --name pr-<n>`.
      If the token may not delete Previews, the sweep is red and so is
      the remove job on close. A push to
      a PR with a merge conflict starts no workflow, so
      its preview keeps the old commit until the conflict is resolved.
      Remove has its own concurrency group, so a late deploy cannot
      displace it. The PR check before a deploy or delete is a
      preflight, not a lock: a push in the short gap after the last
      check can still leave a green result for the older commit, and
      the newer run then updates the preview or fails; a deploy that
      finds the PR closed afterwards deletes the preview itself. A
      reopen during the sweep or a close delete can lose its preview:
      both read the PR again after a real delete and fail the job
      instead of ending green. Re-running an old run by hand can cancel
      a newer build or replace a newer deploy that is still waiting,
      and a close and reopen at the same commit while a deploy finishes
      can leave that run green without a preview until the reopened run
      deploys. Re-run all jobs of the latest run to recover in every
      case (the export artifact lives 1 day).
      There is no automatic stale
      marker until PR 04-3, and a green delete job does not prove the
      URL is gone. Remaining limit: anyone with write access can edit
      a workflow on a branch and so reach repository secrets, which is
      why the token is limited to the one preview Worker. A change to
      the preview tooling takes effect only after it is merged.
- [ ] Make the Fast gate a required check (branch protection), after #119
      (Expo SDK 58 patch versions) merges (D-16). Checked 2026-12-21: #119
      merged on 2026-12-18, so this can be done now; the required checks are
      still "Secret scan (trufflehog)" and "Docs checks".
- [ ] Revoke the possibly leaked `gho_` GitHub token (owner only; the value is
      not recorded here).
- [ ] Check the guia.la domain (owner only).
- [x] Remove the stale CodeQL default-setup configuration in Security settings. (done, checked 2026-12-17: `gh api repos/luandro/guia-la/code-scanning/default-setup` reports "not-configured".)
- [ ] Board task T297: rotate the legacy Cotiju WorldTides and StormGlass keys (D-12).

## Phase 07 (API)

Source: [plan.md](features/phase-07-api/plan.md). Agents keep building locally while these wait. Proposed non-human answers are in [spec.md](features/phase-07-api/spec.md#phase-07-question-proposals), pending senior review.

- [x] Confirm `node:sqlite` as the gating D1 stand-in, or choose workerd as the
      gate. (done 2026-12-11, D-19 in `planning/decisions.md`; #81 in
      `.github/workflows/ci.yml` and `.github/workflows/scheduled.yml`. D-19 chose
      `node:sqlite` per PR and workerd parity by path per PR and weekly.)
- [x] Confirm roles live in D1 (`editor_roles`) with Cloudflare Access as
      authentication only. Record the auth and role-scope approval. (done
      2026-12-11, D-09 in `planning/decisions.md`; #79 and #80)
- [x] **Human-only (item 13):** approve storing editor identity in audit rows and
      its form. (approved 2026-12-17, [#75 comment](https://github.com/luandro/guia-la/pull/75#issuecomment-7819063475):
      "each audit row stores the pseudonymous editor_roles.id of the editor who
      made the change, never the email or a hash of it. Rows are kept 24 months
      (D-17), and the job that deletes older rows must work before real editors
      use the system." The D-17 record is the PR for branch
      `d17-audit-identity`. #120 merged 2026-12-18.)
- [ ] Audit-row retention deletion job must work before real editors use the
      system (condition in the 2026-12-17 audit approval above).
- [x] Provide the Serra timezone. Approve the Serra boat and tide fixture choice.
      (done 2026-12-11, D-21 in `planning/decisions.md` and #80. D-21 chose
      `America/Sao_Paulo` and a synthetic mountain fixture with no boats or tides.)
- [ ] **Human-only (items 2, 5, 11):** Cloudflare steps, each needing a recorded yes: staging D1 and R2 (R2 needs a payment method on the account), an Access application and audience tag with its session duration set to 8 h (limits the accepted JWT-replay risk), `CLOUDFLARE_API_TOKEN`, `wrangler.toml` and any deploy.
- [x] Approve a scheduled parity or restore-drill workflow, if wanted. (done
      2026-12-11, D-19 in `planning/decisions.md`; #81 in
      `.github/workflows/scheduled.yml`, weekly job)
- [x] All listed PRs merged 2026-12-10 to 2026-12-11. (#60 to #69, #72, #74, #75,
      #77, #78 and #79)
- [x] Approve a CI job that runs `pnpm test:parity`, if wanted. (done 2026-12-11,
      D-19 in `planning/decisions.md`; #81 in `.github/workflows/ci.yml`)
- [ ] After staging exists: remote D1 smoke run; measure Worker CPU p95.
- [ ] Quarterly human-witnessed restore drill. Units 07-7 (media), 07-8 (console), 07-11 (rebuild hook) wait on these.
- [ ] 07-10: create the R2 backup bucket (R2 needs a payment method: approval-list item 5, spending) and set the 30-day retention lifecycle rule.
- [ ] 07-10: write the nightly D1 export Workflow to R2 (modeled on `planning/src/phases/phase-07.md`); a scheduled restore drill is the approval item above.
- [ ] 07-10: run a first `wrangler d1 export --remote` against staging, then `pnpm backup:drill -- --dump <file>` on it, and keep the output.
- [ ] 07-10: run the `d1 export` virtual-table refusal demo on a scratch remote D1.
- [ ] 07-10: Time Travel stays an incident recovery path, never the drill.
- [ ] 07-5: after creating the Access application, set the Worker bindings `ACCESS_TEAM_DOMAIN` (the team's full origin, which is the token's `iss`, e.g. `https://<team>.cloudflareaccess.com`, no trailing slash) and `ACCESS_AUD` (the application's audience tag). Until both are set, every `/v1/admin` route answers 401 and public routes are unaffected.
- [x] **Human-only (item 7):** (approved 2026-12-17, [#72 comment](https://github.com/luandro/guia-la/pull/72#issuecomment-7819064184): "env may be its single direct argument, for the named import from ./auth/access-config only.") 07-5: sign off the db-boundary lint exception for `readAccessConfig` (`tools/eslint-rules/db-boundary.mjs`: in the Worker entry, `env` may be the single direct argument of `readAccessConfig`, for a named import of `./auth/access-config` only). It is a guardrail change on a hard PR.
- [x] 07-6a: a place slug in a write body may be 200 characters, but every path validator takes 100, so a longer slug cannot be looked up by slug. Pick one limit. (Resolved in round 2: one shared slug validator, 100 characters; see the 07-6a round 2 note in `docs/features/phase-07-api/plan.md`.)
- [x] 07-6a: the admin draft list holds at most 1000 places; a longer list is refused with a 500. Confirm, or ask for paging. (Paging replaced it in round 2: see the 07-6a round 2 note in `docs/features/phase-07-api/plan.md`.)
- [ ] 07-6a: re-run `pnpm test:parity` on Node 24.13.0. #74 merged 2026-12-11 (UTC). The
      recorded junior run was on Node v22.22.3 (24 passed). No run on Node 24.13.0
      is recorded in this repo. `.github/workflows/ci.yml` now runs parity on
      Node 24 from `.nvmrc` (#81).
- [x] **Human-only (item 13):** 07-6b: approve storing `places.created_by` as `editor_roles.id` (a pseudonymous id, linkable to the email in that table) for the ownership rule (approval-list item 13 territory). The audit row still stores no identity (true at the time; the D-17 amendment of 2026-12-17 later stores the editor_roles.id in audit rows). (approved 2026-12-17, [#75 comment](https://github.com/luandro/guia-la/pull/75#issuecomment-7819062653): "for the ownership rule only. Role ids are never reused, ownership never moves by itself when an email is added again, and places without an owner are managed by an admin.")
- [x] **Human-only (item 3):** 07-6b: decide whether published-place PATCH should adopt publish's creator-or-admin rule instead of the current same-destination editor scope. This would change authorization scope. (decided 2026-12-17, [#75 comment](https://github.com/luandro/guia-la/pull/75#issuecomment-7819063475): published places use suggested edits; the creator and the destination's admins edit directly, other editors of that destination send a suggestion. Not built yet; see the comment for the retention and scope limits.)
- [ ] Set D-28 and ADR-0030 status to approved (owner decided items 3 and 13 on #75: https://github.com/luandro/guia-la/pull/75#issuecomment-7819063475)
- [x] Item 13 (D-28 suggestions): store the author's and decider's `editor_roles` ids, never an email; delete suggestions 24 months after they were sent; signed-in editors only (decided 2026-12-17, [#75 comment](https://github.com/luandro/guia-la/pull/75#issuecomment-7819063475)).
- [ ] 07-6b: re-run `pnpm test:parity` on Node 24.13.0. #75 merged 2026-12-11 (UTC). The
      recorded run was on Node v22.22.3 (30 passed). No run on Node 24.13.0 is
      recorded in this repo. `.github/workflows/ci.yml` now runs parity on Node 24
      from `.nvmrc` (#81).
- [ ] **Human-only (item 13):** 07-12: decide live persistence of cost counters, recorded fields and retention, and whether to approve O2's per-request cost log line for Workers Logs. Not built. Local prototyping may use synthetic counters; the current contract reports `scope: "isolate"`.
- [ ] **Human-only (item 3):** 07-12 O3: a platform-wide cost view needs a separate platform role (roles are per destination). Not built.
- [ ] 07-14: set `CF_PLAN = "paid"` and add the `RATE_LIMITER` binding only after the account moves to Workers Paid (both need a recorded owner yes; until then the var is absent and the code reads Free, and the rate limit is a no-op).

## Phase 08 (visitor widgets)

- [ ] S6 phone test (08-1a, needs EAS builds under D-08). Steps are in
      `docs/spikes/S6.md` ("What the owner needs to run"): on a scratch branch an
      agent adds `@maplibre/maplibre-react-native@11.5.1` and a throwaway demo
      screen; you run one `development` EAS build for Android (iOS when 04b is
      active), create an offline pack for Cotijuba (z10 to z15), switch to
      airplane mode, restart and record whether the map, attribution and markers
      still show. The phase 06 EAS
      check builds finished on 2026-12-21; it now waits for a free build slot
      (#178, January). If the test fails, the fallback is the static map plus external maps links (review A4).
      The native map adapter (08-1c) starts after this result.

## Phase 09 (migration and field pilot)

Source: the Phase 09 planning packet in PR #106
(`docs/features/phase-09-migration-pilot/`). The verification campaign is
human-paced and may start before Phase 07/08 finish; the import cannot. Agents
never touch the legacy database or real import rows.

Can start now:

- [x] Merge PR #106 (the Phase 09 plan) when ready. Claude and Codex both
      reviewed head 0602052 on 2026-12-19 with no blocking findings. (done
      2026-12-19, #106 merged)
- [ ] Choose the Cotijuba local editor and a backup who will check sources and
      keep content current.
- [ ] Start the source checks: boat routes, times and validity dates with the
      operators, and where each place coordinate comes from. Record each source
      by role or organization (never a named person), the check date and a
      public correction contact (a role or organization channel). These are
      source-level findings; the per-record check comes after the export.
- [ ] **Human-only (item 9):** D-11 content licensing (09-2): keep MIT for code
      and decide content terms separately; rule keep, ask or drop for each
      source or asset class, including media redistribution. Legacy user photos
      are dropped by default. Record it in `planning/decisions.md`.
- [ ] Before the export: rotate the legacy WorldTides and StormGlass keys (D-12,
      board task T297, listed above) or record an explicit deferral.
- [ ] **Human-only (item 13):** approve the pilot withdrawal and recovery policy
      and the six-locale privacy notice text (09-0n), then authorize its staging
      publication. Real consent collection waits for the live notice.
- [ ] **Human-only (item 13):** set the pilot research terms: recruitment,
      consent terms, device list and pass thresholds.

Decisions that unblock later Phase 09 work:

- [ ] Imported Places (hard input to 09-0s and 09-5): pick one. (a) Allow an
      explicit, journaled ownership assignment on imported drafts; (b) grant
      the pilot editor and backup Cotijuba admin roles (item 3); or (c) the
      owner or an admin publishes and corrects imported Places.
- [ ] Set D-28 and ADR-0030 to approved (listed under Phase 07). The
      suggested-edits units, including SE-1 and the SE-4 audit pruning, wait on
      it, and 09-0s waits on SE-1.

Later, owner-only (agents get counts and checksums only):

- [ ] **Human-only (items 2 and 8):** after D-11, verify legacy backup/PITR
      restorability, then run the read-only same-snapshot export with its count
      manifest, stored encrypted outside git (09-3). Use
      `docs/runbooks/legacy-export.md`.
