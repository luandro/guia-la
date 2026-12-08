# Human to-do

Items only the owner can do. Agents add rows here and keep working; they do not
wait. Check a row off when done and note the date. Approvals must be a comment
or review from the owner on the PR, or an entry in `planning/decisions.md`.

## Owner closeout (answered 2026-12-08)

Owner answers given to the orchestrator in the 2026-12-08 closeout session.
They are not recorded approvals yet: a decisions PR (not opened yet) drafts
them for `planning/decisions.md`, and the owner records approval on that PR
(a comment naming the approved head SHA) before it merges. The rows below are
what is still left for the owner to do.

- [ ] Merge the Phase 07 stack in order with `.state/owner/merge-phase07.sh`
      (machine-local, not committed): #60 to #69, then #72, #74, #75, #78, #76,
      #77, then #79 (auth proofs, stacked on #78) once both reviews pass.
- [ ] Make the Fast gate a required check (the CodeQL row is below).
- [ ] Create a Cloudflare API token scoped to the one account (Workers, D1, R2
      edit), kept as an environment variable or repository secret only.
- [ ] Create the Cloudflare Access application for the admin API and set its
      session duration to 8 h (this limits the accepted JWT-replay risk).
- [ ] Create the staging D1 database and R2 bucket (R2 needs a payment method
      on the account, even on the Free plan), then approve a `wrangler.toml`
      that binds them. No deploy happens without a recorded yes.
- [ ] Approve the governance PRs: CI gates, decisions, then #51 to #56 and #58
      once their conflicts are fixed.

## Phase 05 PRs waiting on the owner

- [ ] #51 — approve the 3 new visual baseline PNGs (root, list, detail pages).
- [ ] #52 — approve the quality-budgets and flaky-test protocol.
- [ ] #54 — governance approval; post the exact comment
      `gitleaks-config-approved ef2462c87e0ac79e2715f76191927c19d57fe230`; enable
      the Dependency graph (Settings, Code security) so Dependency review stops
      failing with `Forbidden`.
- [ ] #55 — governance approval; decide whether fork PRs upload the test-report artifact.
- [ ] #56 — review the red/green evidence (partial 05-9 until #54 and #55 land).

## Decisions

- [ ] Keep `pnpm deps:check` as a per-PR gate, or move it to a scheduled job. Expo patch releases broke it on every branch for three days.
- [ ] D-13b (no visitor accounts) is still `proposed`; does the credential check also serve it?
- [ ] Record in `planning/decisions.md`: negation suppression removed in the credential check (#53); #54 approval by head-SHA comment instead of a label.
- [ ] D-04 (Workers + Hono + D1 + R2) is still `proposed`. Phase 07 code is built on it; confirm or redirect.

## Accounts, secrets and settings (Phase 04 and later)

- [ ] `EXPO_TOKEN` and `eas init` (EAS build jobs fail only for want of the token).
- [ ] Cloudflare API token (Workers preview deploys, and Phase 07 staging D1/R2).
- [ ] Make the Fast gate a required check (branch protection).
- [ ] Remove the stale CodeQL default-setup configuration in Security settings.
- [ ] Board task T297: rotate the legacy Cotiju WorldTides and StormGlass keys (D-12).

## Phase 07 (API)

Source: docs/features/phase-07-api/plan.md. Agents keep building locally while these wait.

- [ ] Confirm `node:sqlite` as the gating D1 stand-in with a non-gating workerd parity run (manual `pnpm test:parity`), or choose workerd as the gate. This deviates from the phase page's Miniflare-per-PR line.
- [ ] Confirm roles live in D1 (`editor_roles`) with Cloudflare Access as authentication only (inside approved D-09). Record the auth and role-scope approval.
- [ ] Approve audit rows that keep editor identity (approval-list item 13) and a retention period (24 months proposed, inferred).
- [ ] Provide the Serra timezone; approve the Serra boat/tide fixture choice.
- [ ] Cloudflare steps, each needing a recorded yes: staging D1 and R2, an Access application and audience tag, `CLOUDFLARE_API_TOKEN`, `wrangler.toml` and any deploy.
- [ ] Approve a scheduled parity or restore-drill workflow, if wanted (none is added by this feature).
- [ ] Confirm the declined `allowBuilds` entry `workerd: false` in `pnpm-workspace.yaml` (07-0b; `pnpm test:parity` passes with the workerd install script blocked). Flip it to `true` only if a future install needs the script.
- [ ] Merge the stacked hard PRs in order: #60, then 07-0b, then the rest. Each is a hard PR: it needs the full review cycle recorded on the PR (both seniors' verdicts are on each PR), and the owner merges them in order. `SKIP_BUGHUNT` is never used on them (APPROVAL-LIST).
- [ ] Decide which table is the source of truth for applied migrations in staging, wrangler `d1_migrations` or our `migrations_log`, before the first deploy (07-1a keeps `migrations_log` for the test runner only).
- [ ] Approve a CI job that runs `pnpm test:parity`, if wanted (needs a workflow edit; parity is a manual evidence gate until then).
- [ ] Read the Workers Free daily request and D1 read limits; decide whether public reads need an edge cache rule or rate limit.
- [ ] After staging exists: remote D1 smoke run; measure Worker CPU p95.
- [ ] Quarterly human-witnessed restore drill. Units 07-7 (media), 07-8 (console), 07-11 (rebuild hook) wait on these.
- [ ] 07-2: governance approval for the db-boundary lint wiring (`eslint.config.js`, `eslint.db-boundary.config.mjs`, `pnpm lint:db-boundary`). Decide whether the rule also covers `tools/` (today apps/ and packages/ only: tools pass process `env` around) and whether `apps/app` keeps `checkEnv: false`.
- [ ] 07-2: confirm `resolveDestination` returns `null` (not a thrown error) for an unknown slug, and that the Worker entry may not pass `env` to `app.fetch` (the rule forbids it; 07-3 must hand the context in another way).
- [ ] 07-4a: decide whether a categories read route is wanted (the spec lists none; not built).
- [ ] 07-4a: confirm the unsupported-locale error code `unsupported_locale` (status 400; the brief said bad_request, the contract list already had this code).
- [ ] 07-4c: a failed latest fetch for the covering series' source now answers `provider_failed` (spec reading, both seniors). Decide whether to relax it later to an available payload with `last_fetch_failed: true`.
- [ ] 07-4c: confirm the staleness threshold (7 days since `fetched_at`) and the extra reason code `series_invalid` (spec lists `no_series`, `stale`, `provider_failed`).
- [ ] 07-5: after creating the Access application, set the Worker bindings `ACCESS_TEAM_DOMAIN` (the team's full origin, which is the token's `iss`, e.g. `https://<team>.cloudflareaccess.com`, no trailing slash) and `ACCESS_AUD` (the application's audience tag). Until both are set, every `/v1/admin` route answers 401 and public routes are unaffected.
- [ ] 07-5: sign off the db-boundary lint exception for `readAccessConfig` (`tools/eslint-rules/db-boundary.mjs`: in the Worker entry, `env` may be the single direct argument of `readAccessConfig`, for a named import of `./auth/access-config` only). It is a guardrail change on a hard PR.
- [ ] 07-5: the spec's denial log carries an email hash (requirement 6); as built it carries none, by the review decision. Confirm which the spec should say.
- [ ] 07-6a: decide whether audit rows store the editor's identity (a raw email or a keyed hash) and for how long (24 months proposed, inferred). As built they store none: the `editor` column is the fixed marker `redacted` and `actor_role` holds only the role. The spec names a raw email in one place (requirement 7) and a hash plus a role in another (Security); resolve the wording.
- [ ] 07-6a: approve the hand-written migration 0002. drizzle-kit would rebuild `places` (PRAGMA foreign_keys=OFF plus a `__new_` table, which D1 and the migration guard refuse) to add the version check, so the SQL is five `ALTER TABLE … ADD` statements plus `CREATE UNIQUE INDEX content_audit_write_token_idx`, written by hand; the journal entry and snapshot are generated.
- [x] 07-6a: a place slug in a write body may be 200 characters, but every path validator takes 100, so a longer slug cannot be looked up by slug. Pick one limit. (Resolved in round 2: one shared slug validator, 100 characters; see the 07-6a round 2 note in `docs/features/phase-07-api/plan.md`.)
- [ ] 07-6a: the admin reads leave out a stored row the response contract cannot serve (only a row written outside the API can be one) and answer 404 for it. Confirm, or widen the read contract when 07-6b allows partial translation entries.
- [x] 07-6a: the admin draft list holds at most 1000 places; a longer list is refused with a 500. Confirm, or ask for paging. (Paging replaced it in round 2: see the 07-6a round 2 note in `docs/features/phase-07-api/plan.md`.)
- [ ] 07-6a: re-run `pnpm test:parity` on Node 24.13.0 before merge. The junior run took it on Node v22.22.3 (24 passed) because it could not execute the 24.13.0 binary.
- [ ] 07-6b: approve storing `places.created_by` as `editor_roles.id` (a pseudonymous id, linkable to the email in that table) for the ownership rule (approval-list item 13 territory). The audit row still stores no identity.
- [ ] 07-6b: confirm media stays `draft` until 07-7 has an upload path; the registration route stores metadata only (`storage_key` included) and no public route serves media.
- [ ] 07-6b: spec requirement 4 says the API clears `machineTranslated` per field; the stored shape has one flag per locale entry, so a review clears the entry (name and summary). Decide the wording or a schema change.
- [ ] 07-6b: re-run `pnpm test:parity` on Node 24.13.0 before merge (30 passed on Node v22.22.3).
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
