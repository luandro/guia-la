# Human to-do

Last reconciled with GitHub: 2026-12-11.

Items only the owner can do. Agents add rows here and keep working; they do not
wait. Check a row off when done and note the date. Approvals must be a comment
or review from the owner on the PR, or an entry in `planning/decisions.md`.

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

- [ ] #51: approve the 3 new visual baseline PNGs (root, list, detail pages).
      #51 merged 2026-12-11. Owner approval of the PNGs is not recorded on the PR.
- [ ] #52: approve the quality-budgets and flaky-test protocol. #52 merged
      2026-12-11. Owner approval is not recorded on the PR. `docs/quality/budgets.md`
      still lists unchosen owner approval options.
- [x] #54: governance approval; post the exact comment
      `gitleaks-config-approved dd5aef6c325f6726d69e0f0410444547f3595b04`; enable
      the Dependency graph (Settings, Code security) so Dependency review stops
      failing with `Forbidden`. (done 2026-12-11, #54)
- [x] #55: governance approval; decide whether fork PRs upload the test-report
      artifact. (done 2026-12-11, #55. Owner approval on the PR chose upload on
      fork PRs too, with 7 day retention.)
- [ ] #56: review the red/green evidence. #56 merged 2026-12-11 under D-24. No
      owner review is recorded on the PR. `docs/quality/red-green-demo.md` still
      marks the CI gitleaks demo pending after #54.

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
      Approve the test-first exception. Dismiss CodeQL alert 16
      (`js/bad-code-sanitization` in `tools/eslint-rules/package-boundary.test.ts:65`)
      as a false positive. The string is a hard-coded lint fixture passed to
      ESLint's `lintText`, never evaluated. #69 merged 2026-12-11. The owner
      approval on the PR approves the merge. It does not mention this exception
      or alert 16. CodeQL alert 16 is still open.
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
      manifest or lockfile changes.)
- [x] D-13b (no visitor accounts): approved by the owner on 2026-12-08; the credential check serves it with D-13a.
- [x] Record in `planning/decisions.md`: negation suppression removed in the
      credential check (#53); #54 approval by head-SHA comment instead of a label.
      (done 2026-12-11, #80, D-20 in `planning/decisions.md`)
- [x] D-04 (Workers + Hono + D1 + R2): approved by the owner on 2026-12-08; staging CPU/D1 measurements still pending.

## Accounts, secrets and settings (Phase 04 and later)

- [ ] `EXPO_TOKEN` and `eas init` (EAS build jobs fail only for want of the token).
- [ ] Cloudflare API token (Workers preview deploys, and Phase 07 staging D1/R2).
- [ ] Make the Fast gate a required check (branch protection).
- [ ] Remove the stale CodeQL default-setup configuration in Security settings.
- [ ] Board task T297: rotate the legacy Cotiju WorldTides and StormGlass keys (D-12).

## Phase 07 (API)

Source: docs/features/phase-07-api/plan.md. Agents keep building locally while these wait.

- [x] Confirm `node:sqlite` as the gating D1 stand-in, or choose workerd as the
      gate. (done 2026-12-11, D-19 in `planning/decisions.md`; #81 in
      `.github/workflows/ci.yml` and `.github/workflows/scheduled.yml`. D-19 chose
      `node:sqlite` per PR and workerd parity by path per PR and weekly.)
- [x] Confirm roles live in D1 (`editor_roles`) with Cloudflare Access as
      authentication only. Record the auth and role-scope approval. (done
      2026-12-11, D-09 in `planning/decisions.md`; #79 and #80)
- [ ] Approve storing editor identity in audit rows (approval-list item 13) and
      its form. The 24 month retention is approved in D-17 in
      `planning/decisions.md` (#80 merged 2026-12-11). D-17 says no identity form
      is approved. As built, rows store `redacted`.
- [x] Provide the Serra timezone. Approve the Serra boat and tide fixture choice.
      (done 2026-12-11, D-21 in `planning/decisions.md` and #80. D-21 chose
      `America/Sao_Paulo` and a synthetic mountain fixture with no boats or tides.)
- [ ] Cloudflare steps, each needing a recorded yes: staging D1 and R2 (R2 needs a payment method on the account), an Access application and audience tag with its session duration set to 8 h (limits the accepted JWT-replay risk), `CLOUDFLARE_API_TOKEN`, `wrangler.toml` and any deploy.
- [x] Approve a scheduled parity or restore-drill workflow, if wanted. (done
      2026-12-11, D-19 in `planning/decisions.md`; #81 in
      `.github/workflows/scheduled.yml`, weekly job)
- [ ] Confirm the declined `allowBuilds` entry `workerd: false` in `pnpm-workspace.yaml` (07-0b; `pnpm test:parity` passes with the workerd install script blocked). Flip it to `true` only if a future install needs the script.
- [x] All listed PRs merged 2026-12-10 to 2026-12-11. (#60 to #69, #72, #74, #75,
      #77, #78 and #79)
- [ ] Decide which table is the source of truth for applied migrations in staging, wrangler `d1_migrations` or our `migrations_log`, before the first deploy (07-1a keeps `migrations_log` for the test runner only).
- [x] Approve a CI job that runs `pnpm test:parity`, if wanted. (done 2026-12-11,
      D-19 in `planning/decisions.md`; #81 in `.github/workflows/ci.yml`)
- [ ] Read the Workers Free daily request and D1 read limits; decide whether public reads need an edge cache rule or rate limit.
- [ ] After staging exists: remote D1 smoke run; measure Worker CPU p95.
- [ ] Quarterly human-witnessed restore drill. Units 07-7 (media), 07-8 (console), 07-11 (rebuild hook) wait on these.
- [ ] 07-2: governance approval for the db-boundary lint wiring (`eslint.config.js`, `eslint.db-boundary.config.mjs`, `pnpm lint:db-boundary`). Decide whether the rule also covers `tools/` (today apps/ and packages/ only: tools pass process `env` around) and whether `apps/app` keeps `checkEnv: false`.
- [ ] 07-2: confirm `resolveDestination` returns `null` (not a thrown error) for an unknown slug, and that the Worker entry may not pass `env` to `app.fetch` (the rule forbids it; 07-3 must hand the context in another way).
- [ ] 07-4a: decide whether a categories read route is wanted (the spec lists none; not built).
- [ ] 07-4a: confirm the unsupported-locale error code `unsupported_locale` (status 400; the brief said bad_request, the contract list already had this code).
- [ ] 07-4c: a failed latest fetch for the covering series' source now answers `provider_failed` (spec reading, both seniors). Decide whether to relax it later to an available payload with `last_fetch_failed: true`.
- [ ] 07-4c: confirm the staleness threshold (7 days since `fetched_at`) and the extra reason code `series_invalid` (spec lists `no_series`, `stale`, `provider_failed`).
- [ ] 07-10: create the R2 backup bucket (R2 needs a payment method: approval-list item 5, spending) and set the 30-day retention lifecycle rule.
- [ ] 07-10: write the nightly D1 export Workflow to R2 (modeled on `planning/src/phases/phase-07.md`); a scheduled restore drill is the approval item above.
- [ ] 07-10: run a first `wrangler d1 export --remote` against staging, then `pnpm backup:drill -- --dump <file>` on it, and keep the output.
- [ ] 07-10: run the `d1 export` virtual-table refusal demo on a scratch remote D1.
- [ ] 07-10: Time Travel stays an incident recovery path, never the drill.
- [ ] 07-5: after creating the Access application, set the Worker bindings `ACCESS_TEAM_DOMAIN` (the team's full origin, which is the token's `iss`, e.g. `https://<team>.cloudflareaccess.com`, no trailing slash) and `ACCESS_AUD` (the application's audience tag). Until both are set, every `/v1/admin` route answers 401 and public routes are unaffected.
- [ ] 07-5: sign off the db-boundary lint exception for `readAccessConfig` (`tools/eslint-rules/db-boundary.mjs`: in the Worker entry, `env` may be the single direct argument of `readAccessConfig`, for a named import of `./auth/access-config` only). It is a guardrail change on a hard PR.
- [ ] 07-5: the spec's denial log carries an email hash (requirement 6); as built it carries none, by the review decision. Confirm which the spec should say.
- [ ] 07-6a: decide whether audit rows store the editor's identity (a raw email or
      a keyed hash). As built they store none. The `editor` column is the fixed
      marker `redacted` and `actor_role` holds only the role. The spec names a raw
      email in one place (requirement 7) and a hash plus a role in another
      (Security). Resolve the wording. The 24 month retention is approved in D-17
      in `planning/decisions.md` (#80). D-17 says no identity form is approved.
- [ ] 07-6a: approve the hand-written migration 0002. drizzle-kit would rebuild `places` (PRAGMA foreign_keys=OFF plus a `__new_` table, which D1 and the migration guard refuse) to add the version check, so the SQL is five `ALTER TABLE … ADD` statements plus `CREATE UNIQUE INDEX content_audit_write_token_idx`, written by hand; the journal entry and snapshot are generated.
- [x] 07-6a: a place slug in a write body may be 200 characters, but every path validator takes 100, so a longer slug cannot be looked up by slug. Pick one limit. (Resolved in round 2: one shared slug validator, 100 characters; see the 07-6a round 2 note in `docs/features/phase-07-api/plan.md`.)
- [ ] 07-6a: the admin reads leave out a stored row the response contract cannot serve (only a row written outside the API can be one) and answer 404 for it. Confirm, or widen the read contract when 07-6b allows partial translation entries.
- [x] 07-6a: the admin draft list holds at most 1000 places; a longer list is refused with a 500. Confirm, or ask for paging. (Paging replaced it in round 2: see the 07-6a round 2 note in `docs/features/phase-07-api/plan.md`.)
- [ ] 07-6a: re-run `pnpm test:parity` on Node 24.13.0. #74 merged 2026-12-11 (UTC). The
      recorded junior run was on Node v22.22.3 (24 passed). No run on Node 24.13.0
      is recorded in this repo. `.github/workflows/ci.yml` now runs parity on
      Node 24 from `.nvmrc` (#81).
- [ ] 07-6b: approve storing `places.created_by` as `editor_roles.id` (a pseudonymous id, linkable to the email in that table) for the ownership rule (approval-list item 13 territory). The audit row still stores no identity.
- [ ] 07-6b: confirm media stays `draft` until 07-7 has an upload path; the registration route stores metadata only (`storage_key` included) and no public route serves media.
- [ ] 07-6b: spec requirement 4 says the API clears `machineTranslated` per field; the stored shape has one flag per locale entry, so a review clears the entry (name and summary). Decide the wording or a schema change.
- [ ] 07-6b: re-run `pnpm test:parity` on Node 24.13.0. #75 merged 2026-12-11 (UTC). The
      recorded run was on Node v22.22.3 (30 passed). No run on Node 24.13.0 is
      recorded in this repo. `.github/workflows/ci.yml` now runs parity on Node 24
      from `.nvmrc` (#81).
- [ ] Decide whether editors may PATCH a published place directly (today they can, and the change is live at once) or only drafts, with published edits going through a separate review step (07-6a), and whether PATCH re-applies the publish preconditions (today it does not: a published place can be patched into a state publish would refuse, e.g. a whitespace-only summary or a future `checked_at`).
- [ ] 07-9: confirm the tide ingest local time (00:00 America/Belem, UTC cron `0 3 * * *`); it is an assumption, not from a source.
- [ ] 07-9: the cron trigger (`[triggers] crons` in `wrangler.toml`) and any deploy need a recorded yes (approval list).
- [ ] 07-9: the fixture provider writes rows labeled `fixture`; replace it (or empty `TIDE_TARGETS`) before any deploy.
- [ ] 07-9: `"superseded"` is not stored in D1 (the status enum has no such value): it is only in the job result and log. Decide whether a schema change is wanted.
- [ ] 07-9: "retries at most three times" is read as 4 attempts total; confirm.
- [ ] 07-9: `tide_fetch_status` is keyed per source, not per station, so one station's success hides another's failure under the same source. No migration in this unit.
- [ ] 07-12 O1: approve a durable cost store: migration `0003_cost_daily` (a table, against the "later units add no tables" rule) or Analytics Engine (a Cloudflare resource). Today the counts live in one isolate's memory, so the report says `scope: "isolate"`, and retention plus the per-owner cap scan the whole map on every flush and dated read: a durable store with indexes replaces that.
- [ ] 07-12 O2: approve a per-request cost log line for Workers Logs (telemetry, approval-list item 13). Not built.
- [ ] 07-12 O3: a platform-wide cost view needs a separate platform role (roles are per destination). Not built.
- [ ] 07-12 O4: confirm the D1 Free daily quotas before any quota comparison is shown; the cost route shows none.
- [ ] 07-12 O5: `planning/src/phases/phase-07.md:84` says `/v1/meta/cost`; built as `GET /v1/admin/destinations/:slug/cost`, admin-scoped, because `requireRole` reads `:slug` (07-12 plan). Confirm the route, or ask for a platform-level one (see O3).
- [ ] 07-14: set `CF_PLAN = "paid"` and add the `RATE_LIMITER` binding only after the account moves to Workers Paid (both need a recorded owner yes; until then the var is absent and the code reads Free, and the rate limit is a no-op).
