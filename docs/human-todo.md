# Human to-do

Items only the owner can do. Agents add rows here and keep working; they do not
wait. Check a row off when done and note the date. Approvals must be a comment
or review from the owner on the PR, or an entry in `planning/decisions.md`.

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
