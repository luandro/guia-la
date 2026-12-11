# guia.la — decision register (ADR candidates)

Statuses: `proposed` (recommendation, no user decision), `validated` (spike evidence supports it, still needs user), `approved` (explicit user decision or existing project record), `rejected`.
An `approved` entry names who decided it and when in its status line; D-00 and D-13a are approved because the master plan or handoff locks them, the rest are owner decisions. An owner decision is recorded by an owner comment naming the approved head SHA on the PR that adds it, posted before that PR merges (D-20). Evidence links: [review.md](review.md), [research/](research/).

| ID | Decision | Status | Phase gate |
|---|---|---|---|
| D-00 | Platform identity: guia.la platform, Cotijuba pilot, Cotiju = legacy only | approved (handoff "locked for this planning pass") | 00 |
| D-01 | Repository, package scope, app IDs, domain: guia.la-based names; first white-label web deploy on `cotiju.app` | approved (owner, 2026-11-21); buy `guia.la` before first store release | 00 |
| D-02 | Client stack: Expo SDK 58 + Expo Router + RNW + TypeScript, official template | proposed | 02 |
| D-03 | Web rendering/SEO: Router static export + rebuild-on-publish | approved (owner, 2026-11-21); S1 must pass, else fallback to Worker share pages returns to the owner | 02 |
| D-04 | Backend: Cloudflare Workers + Hono + D1 (Drizzle) + R2 | approved (owner accepted, 2026-12-08; staging CPU/D1 measurements pending) | 07 |
| D-05 | Maps: MapLibre native + web behind one contract; OSM tiles for now | approved (owner, 2026-11-21) for pilot; tile source revisited later; S6 still runs | 08 |
| D-06 | Widget exclusion scope: web/JS exclusion required; native exclusion deferred | approved (owner, 2026-11-21) | 06 |
| D-07 | Distribution: one flagship native app with destination picker; destination web profiles | proposed (strongly supported by store policy) | 10 |
| D-08 | CI/build budget: all free tiers for now (no Workers Paid, no Expo Starter) | approved (owner, 2026-11-21) | 04 |
| D-09 | Editor authentication: Cloudflare Access, configured via the `cf` CLI | approved (owner, 2026-11-21); role scope confirmed 2026-12-08 | 07 |
| D-10 | Offline v1: Workbox shell + public JSON on web; SQLite cache on native | proposed | 08 |
| D-11 | Licensing: MIT for code; content license separate | approved for code (owner, 2026-11-21); content open | 00/09 |
| D-12 | Legacy app: rotate leaked third-party keys; stale-data banner | proposed — owner TODO (tsk #297), outside this repo | 01 |
| D-13a | No account required to read public destination information | approved (master plan §01 lists it as intentionally avoided) | 07 |
| D-13b | No visitor accounts at all in v1 | approved (owner accepted, 2026-12-08) | 07 |
| D-14 | i18n from day one: UI in en, pt-BR, es, fr, nl, de; localized content with marked fallback | approved — owner, 2026-11-22; i18n library is chosen by a Phase 02 spike | 02 |
| D-15 | Guardrails first, TDD, AI-native SDLC artifacts (intent/spec/plan, REVIEW.md, verifier, evals) | approved — owner, 2026-11-22 | 00 |
| D-16 | Phase 04 pipeline: native build cadence, previews, checks, free-tier spend and owner-controlled secrets | approved — by the owner on 2026-12-01 (Claude Code session, recorded on the PR that adds this entry) | 04 |
| D-17 | Audit log retention and identity: 24-month retention policy (pruning not built); the editor-identity form is open (Access email or keyed hash) and not implemented (as built: `redacted`); no visitor personal data | approved (owner, 2026-12-08) | 07 |
| D-18 | Accepted Access auth risks: JWT replay until `exp` + 60 s clock skew; JWKS 5 min cache, 1 h stale grace; 8 h session intended (owner to-do, not set yet) | approved (owner, 2026-12-08) | 07 |
| D-19 | Test gate: `node:sqlite` per PR; workerd parity per PR by path and weekly with the backup drill; expo `deps:check` daily | approved (owner, 2026-12-08) | 05/07 |
| D-20 | Governance records: a head-SHA owner comment is approval; the credential lint has no negation suppression | approved (owner, 2026-12-08) | 00 |
| D-21 | Serra demo destination: `America/Sao_Paulo`; synthetic mountain fixture, no boats or tides by design | approved (owner, 2026-12-08) | 07 |
| D-22 | Fork-PR test report: approved (pending #55) that the HTML report uploads on fork PRs too; 7-day retention (set in #55 at `15ea49a`) | approved (owner, 2026-12-08) | 05 |
| D-23 | Cloudflare plan flag: `CF_PLAN` is `free` (default) or `paid`; paid behavior only when paid and the binding exists; v1 on Free | approved (owner, 2026-12-08) | 07 |
| D-24 | Auto-merge policy: an agent merges a main-based PR when two seniors from different families say MERGE at the head and CI is green; approval-list actions, weakened gates, dependency changes, the policy itself and decision statuses stay owner-only | approved (owner, 2026-12-11) | 00 |

---

## D-00 — Platform identity
- **Status:** approved — handoff: "Brand and naming (locked for this planning pass)"
- **Decision:** new platform = guia.la; Cotijuba = first destination config; `cotiju-app` = legacy only. Historical URLs are not renamed.
- **Reversal cost:** low now, high after store listing.

## D-01 — Names and identifiers
- **Status:** approved — by the owner on 2026-11-21. The owner does not own `guia.la` yet but can buy it; use guia.la-based names and IDs now. The first white-label web deploy (Cotijuba) goes on `cotiju.app`
- **Constraint:** buy `guia.la` before the first store release — bundle IDs cannot change after it.
- **Proposal:** repo `guia-la`, npm scope `@guia-la/*`, app slug `guia-la`, bundle/package ID candidate `la.guia.app` (reverse-DNS of an unverified domain — confirm ownership first).
- **Alternatives:** `app.guiala.*` if `guia.la` cannot be secured.
- **Evidence required:** WHOIS/registrar record of `guia.la`, GitHub org/repo availability, store name search.
- **Reversal cost:** bundle IDs are effectively permanent after first store release.

## D-02 — Client stack
- **Status:** proposed
- **Rationale:** one codebase for web/Android/iOS; SDK 58 current (RN 0.88.1, React 19.3, RNW 0.21.4) [research/expo-stack.md]. Official `create-expo-app` over Ignite (SDK 55, React Navigation), Obytes (SDK 54, stale), T3 Turbo (Next/Postgres) [research/backend-stores-starters.md §3].
- **Alternatives:** Next.js web + RN app (two stacks); bare RN (no Router web).
- **Evidence required:** A1 spike — template boots on all three targets.
- **Reversal cost:** high after Phase 06.

## D-03 — Web rendering and SEO
- **Status:** approved — by the owner on 2026-11-21. Spike S1 must still pass; if it fails, the fallback (a) returns to the owner as a new decision
- **Proposal:** `web.output: "static"` explicitly; `generateMetadata()` for OG; `generateStaticParams` from the API at build; editor "publish" triggers a rebuild + deploy (GitHub `repository_dispatch` or Workers Builds hook). Deploy to Cloudflare Workers Static Assets.
- **Alternatives:** (a) Hono-rendered share pages for public detail routes, Expo web for the app shell; (b) `web.output: "server"` on Workers via undocumented `expo-server` workerd adapter [S3] — not recommended.
- **Evidence required:** raw-HTML assertions (`curl`, Playwright with JS disabled) for every place page; rebuild time at 1k pages; WhatsApp preview manual check.
- **Reversal cost:** medium (route layer only if contract kept).

## D-04 — Backend
- **Status:** approved — accepted by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges. Staging CPU-time and D1-limit measurements remain pending follow-ups
- **Rationale:** runs on free tiers per D-08 (approved). D1 Free: about 500 MB per database, 7-day Time Travel, daily row read/write caps (inferred — verify in Phase 04). Workers Paid ($5/mo) would raise this to 10 GB/DB and 30-day Time Travel. R2 has free egress but needs a payment method on the account [research/backend-stores-starters.md §1].
- **Guardrails:** one tenant-scoped repository layer; no FTS5/R*Tree virtual tables in the primary DB (blocks `d1 export`); nightly export to R2; pinned Drizzle.
- **Alternatives:** Neon/Supabase via Hyperdrive (+$15–25/mo, RLS, PostGIS).
- **Evidence:** workerd D1 parity, 36 of 36 cases offline (`pnpm test:parity`, 07-12 round 9), and unit 07-13 (#82), the workerd HTTP smoke. Still pending: staging Worker CPU-time p95 and the D1 Free limit measurements ([docs/human-todo.md](../docs/human-todo.md)).
- **Reversal cost:** medium if all access goes through the repository layer.

## D-05 — Maps
- **Status:** approved — by the owner on 2026-11-21 for the pilot: OSM-derived tiles; the hosted-vs-PMTiles question below is revisited later. Follow the OSM tile usage policy and attribution rules
- **Proposal:** `@maplibre/maplibre-react-native` (native) and `maplibre-gl` (web) behind `@guia-la/map` contract; tiles from an OSM-derived source.
- **Open:** hosted tiles (free tier limits, attribution) vs PMTiles on R2 (one-time extract, cheap, offline-friendly).
- **Evidence required:** S6 (New Arch + offline pack), tile cost estimate for pilot traffic.
- **Fallback:** static map image + "open in Google/Apple Maps" deep link.

## D-06 — Widget exclusion scope
- **Status:** approved — by the owner on 2026-11-21
- **Proposal:** Phase 06 must prove JS/route exclusion for two web profiles with negative assertions, and permission/config composition for the flagship. Per-destination native module exclusion: one-module spike only; general mechanism deferred until a partner native app is approved.
- **Rationale:** flagship app must contain the union; `expo.autolinking.exclude` only documented in `package.json` [S5].
- **Reversal cost:** low — generator already emits capability lists.

## D-07 — Distribution
- **Status:** proposed
- **Rationale:** Apple 4.2.6 allows a single "picker" app, 4.3(a) calls "a separate map app for every city" spam; Google repetitive-content policy pushes aggregation [research/backend-stores-starters.md §2].
- **Exception path:** partner app only when the partner organization owns its store account and content.

## D-08 — CI and build budget
- **Status:** approved — by the owner on 2026-11-21: all free tiers for now. No Workers Paid, no Expo Starter. Upgrading is a new owner decision
- **Consequences:** fast gate on GitHub Actions every PR; native EAS builds only by label/path filter and a weekly or manual cadence, inside 15 Android + 15 iOS builds/month; no Maestro on Expo Workflows (S13 GH Actions emulator is the only E2E route); Workers Free limits (about 100k requests/day, 10 ms CPU per invocation) and D1 Free limits (daily row read/write caps, shorter Time Travel window) apply (free-tier limits inferred, not yet verified here — confirm against [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) and [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) in Phase 04).
- **Superseded proposal:** Expo Starter ($19/mo) + Workers Paid ($5/mo); hard monthly ceiling set by user; alert at 80%.
- **Evidence required:** S12 (minutes per workflow), S13 (GH Actions emulator Maestro flake rate).

## D-09 — Editor authentication
- **Status:** approved — by the owner on 2026-11-21: Cloudflare Access, configured with the `cf` CLI (cf-cli skill). A5 still validates the editor flow; magic link stays the fallback. Role scope confirmed by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Options:** Cloudflare Access (one-time PIN, no auth code in app; JWT verified in Worker) vs magic link stored in D1.
- **Guardrail:** roles (`editor`, `admin`) scoped to `destinationId`; server checks on every write; visitors never authenticate.
- **Role scope (owner, 2026-12-08):** roles are per destination (the route's `:slug`), `editor` or `admin`. `requireRole` reads D1 on every request, with no cache, so a role change or a revocation applies to the next request. Proved by `apps/api/test/auth/probe-*.test.ts` (#79).

## D-10 — Offline v1
- **Status:** proposed
- **Proposal:** web = Workbox precache of app shell + public JSON snapshots per destination (versioned, max-age shown to users); never cache authenticated responses; native = SQLite/file cache of the same snapshots. No `expo-sqlite` on web until S8.
- **Rationale:** legacy cached all Supabase responses for 24 h incl. authenticated (#65).

## D-11 — Licensing
- **Status:** approved — by the owner on 2026-11-21 for code: MIT. Content license is still open (Phase 09 rights review)
- **Note:** code license and content license are separate; legacy media/data rights unverified; do not presume redistributability.

## D-12 — Legacy key rotation
- **Status:** proposed — owner TODO, tracked as tsk #297 (2026-11-21); outside guia.la
- **Finding:** legacy public JS bundles WorldTides/StormGlass keys [research/legacy-cotiju-audit.md]. Recommend rotation and moving calls server-side; no agent action authorized.

## D-13a — No account required to read
- **Status:** approved — master plan §01 "What we intentionally avoid: Accounts required to read public destination information"

## D-13b — No visitor accounts at all in v1
- **Status:** approved — accepted by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Decision:** ship v1 with editor accounts only; introduce visitor accounts only when a concrete feature needs them.
- **Evidence:** #53's no-credential-prompt check, wired into CI by the CI-gates PR #81, and the 07-13 route-table asserts (#82).

## D-14 — Internationalization from day one
- **Status:** approved — by the owner on 2026-11-22. The i18n library is chosen by a Phase 02 spike.
- **Decision:** UI locales `en`, `pt-BR`, `es`, `fr`, `nl`, `de`, all required from Phase 02. No hardcoded user-facing strings. CI fails on a missing key in any locale.
- **Content:** localized fields; each destination declares a default locale (Cotijuba: `pt-BR`). A missing translation falls back to the default locale and is shown as untranslated, never silently. Machine-translated text carries `machineTranslated` until a human reviews it.
- **Web:** locale-prefixed routes (`/pt-BR/places/...`) with `hreflang` and per-locale OG tags. Static export emits one page per locale: this multiplies S1 page count and build time — measure it.
- **Formatting:** `Intl` for dates, numbers, currency and units, in the destination timezone. No RTL locale in the set.
- **Options for the library (proposed):** `expo-localization` + i18next/react-i18next vs Lingui.
- **Reversal cost:** high once strings and routes ship without it — that is why it starts in Phase 02.

## D-15 — Guardrails first, TDD, AI-native SDLC
- **Status:** approved — by the owner on 2026-11-22.
- **Guardrails first:** every phase lands its gates before or with its first feature PR: pre-commit (trufflehog, formatter, lint on staged files, fast typecheck); CI (trufflehog, ESLint + boundary rules, `tsc --noEmit`, unit/contract tests, i18n key completeness, Playwright e2e smoke, axe, bundle exclusion, docs checks); dependency audit plus Dependabot/Renovate; CodeQL (free on public repos); Claude Code hooks (deny reading `.env*`/`.dev.vars`, block edits to generated paths, block test edits during bug-fix tasks, format after edit).
- **Quality over quantity:** each gate names the failure class it catches. A flaky gate, or one that never catches anything, is fixed or removed.
- **TDD:** red, green, refactor. A behavior change commits its failing test first; PR evidence quotes the red and green runs. A bug fix commits a reproducing test, confirms the failure reason, then fixes without editing that test.
- **AI-native SDLC** ([playbook](https://claude.com/resources/articles/the-ai-native-sdlc-playbook)): per feature `docs/features/<slug>/intent.md` -> `spec.md` -> `plan.md`; one check command that exits non-zero; `REVIEW.md` passes (bugs, security, compliance), at most five nits; read-only verifier subagent; the authoring agent never approves its own PR; agent evals (20–50 real tasks) in CI on changes to `CLAUDE.md`, `AGENTS.md`, `.claude/**` and skills (Phase 10); incidents become evals and lessons in `docs/lessons/`.
- **Reversal cost:** low per gate; high for TDD discipline if skipped early.

## D-16 — Phase 04 pipeline choices
- **Status:** approved — by the owner on 2026-12-01 (Claude Code session, recorded on the PR that adds this entry)
- **Native cadence:** follow D-08. Native EAS builds run on the `native` label or a path filter, plus a weekly schedule and a manual `workflow_dispatch`. Never nightly, never per PR.
- **iOS:** Android device builds plus iOS **simulator** builds, which need no Apple account. Real-device iOS builds wait for a new owner decision on the Apple Developer Program ($99/year).
- **Required checks:** the Phase 04 fast gate becomes a required check after three consecutive green PRs. `pnpm visual` and `pnpm a11y:app` start as non-required jobs. Changing branch protection is still an owner action.
- **Spend:** $0 ceiling, free tiers only (D-08). Alert at 80% of each free allowance (EAS builds, preview host requests). The alert opens a GitHub issue labelled `budget`.
- **Preview host:** Cloudflare Workers Static Assets with version preview URLs, if task 2 verifies that they serve the PR export, update on push and go away on close. Otherwise Expo Hosting PR previews. The reason is recorded in `docs/pipeline/provenance.md`. Workers use the `luandro` Cloudflare account.
- **Expo account:** a free Expo organization (for example `guia-la`) owned by the owner's personal Expo account.
- **Secrets:** the owner creates every token (`EXPO_TOKEN`, a Cloudflare API token if Workers are used) and adds it to the GitHub Actions secrets. Agents reference names only, never values, and stop and ask when a PR first needs one.
- **Standing approval for Phase 04 workflow PRs:** an agent may merge a Phase 04 PR that changes `.github/workflows/` when both seniors (Opus 5.5 and codex gpt-6.2-sol) say MERGE with high confidence, their verdicts are recorded on the PR, and CI is green. This does not cover secrets, deploys, branch protection, account linkage or a paid plan; each of those still needs an owner yes. Since 2026-12-11, agent merges follow D-24 instead, including its stop list (note added by the D-24 amendment; this entry's status is unchanged).
- **Reversal cost:** low; each choice is a workflow or config edit.

## D-17 — Audit log identity and retention
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Decision:** the retention policy for audit rows is 24 months (enforcement pending: no pruning job yet). The owner approved the retention only; no editor-identity form is approved. No visitor personal data is stored.
- **What an audit row holds** (`content_audit` in [packages/db/src/schema/admin.ts](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/packages/db/src/schema/admin.ts#L36)): destination id; source and source URL; `checked_at` and `occurred_at` instants; `editor` and `actor_role`; entity type and id; action (`create`, `update`, `publish`, `unpublish`, `delete`); route; short before/after summaries; write token. The summaries hold versions and changed column names, never content text or an address (07-6a).
- **As built:** 07-6a writes the fixed marker `redacted` in `editor` ([place-audit.ts:17](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/packages/db/src/place-audit.ts#L17)), so no identity is stored today; 07-6b stores `places.created_by` as the pseudonymous `editor_roles.id`. Storing an identity in audit rows is an open follow-up, not an approved change.
- **Open (owner):** whether to store an identity at all, and if so its form: the raw Access email or a keyed hash (the 07-6a spec names both). The implementation is pending.
- **Open:** the job that prunes or archives rows after 24 months is not built. Approval-list item 13 still governs the telemetry side.

## D-18 — Accepted Access auth risks
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Accepted risks:** an Access JWT can be replayed until its `exp` plus 60 s of allowed clock skew ([access-jwt.ts:22](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/apps/api/src/auth/access-jwt.ts#L22), [access-jwt.ts:115](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/apps/api/src/auth/access-jwt.ts#L115)); `iat` is not checked and `nbf` only when present ([access-jwt.ts:113-119](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/apps/api/src/auth/access-jwt.ts#L113)). The JWKS is cached for 5 minutes, and a keyset past that TTL is still served for up to 1 hour when refetches fail ([jwks.ts:81,84,289](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/apps/api/src/auth/jwks.ts#L81)).
- **Mitigation:** the Access application session duration is intended to be 8 hours (an owner to-do; not set yet), which would shorten the replay window.

## D-19 — Test gate and parity cadence
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Decision:** `node:sqlite` stays the D1 stand-in and the per-PR gate. The workerd parity run is path-filtered per PR, and runs weekly on main together with the backup drill. Expo `deps:check` runs daily and when a manifest or lockfile changes.

## D-20 — Governance records
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Head-SHA approval:** an owner comment on a governance PR that names the approved head SHA is a recorded approval; a label or a review is not the only form. #54 is the first planned use of this procedure; its owner comment is pending.
- **Credential lint:** negation suppression was removed from the #53 string lint (commit `0e487a1`). For authors: a negated prompt such as "sign-in is not required" is still flagged; a false positive costs a reworded string, while a false negative would hide a real prompt. Justified exceptions go in `tools/no-credential-check/allowlist.json` with a reason (empty today).

## D-21 — Serra demo destination data
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Decision:** Serra's time zone is `America/Sao_Paulo` (already in `packages/fixtures/serra/destination.json`). The Serra fixture is a synthetic mountain destination with no boats and no tides, by design.

## D-22 — Fork-PR test report artifact
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Decision:** the HTML test report artifact is to upload on fork PRs too (pending #55, which adds the upload; the artifact link goes in the job summary); 7 days is the approved retention. #55 sets `retention-days: 7` at `15ea49a` ([ci.yml:189](https://github.com/luandro/guia-la/blob/15ea49a5ec44fbd8a53dc55f342fc937999f37e5/.github/workflows/ci.yml#L189)); it applies once #55 merges. A `pull_request` run from a fork gets a read-only token and no secrets.

## D-23 — Cloudflare plan flag
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Decision (implementation pending in 07-14, branch `p07-14`):** a Worker var `CF_PLAN` is `"free"` (the default; an unknown value falls back to free) or `"paid"`. Paid-only behavior turns on only when the flag is `"paid"` and the needed binding exists. v1 must work on the Free plan.
- **Current sizing:** ingest caps at `MAX_TARGETS = 8`, which the code comments as 8 targets x (2 reads + 4 attempts) = 48 <= 50 D1 queries per invocation ([job.ts:20-21](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/apps/api/src/ingest/job.ts#L20)).

## D-24 — Auto-merge policy
- **Status:** approved — owner, 2026-12-11 (chosen in a Claude Code session; the recorded approval is the owner's comment naming the head SHA on the PR that amends this entry)
- **Decision:** an agent may merge a PR based on `main`, including governance and workflow files, when all conditions in AGENTS.md hold at the exact head. Two seniors from different model families must each say `VERDICT: MERGE` in fresh sessions that wrote no commit on the PR. Any push invalidates both verdicts; either senior may veto with `NEEDS-HUMAN`. CI must be green on a run against current `main`, mergeStateStatus CLEAN, and review threads resolved. A behaviour change needs a test committed red first and quoted red and green runs. A hard PR runs the PR review cycle first; `SKIP_BUGHUNT=1` is allowed for the merge after that.
- **Stop list:** approval-list actions 1-6, 8, 10, 11 and 13; removing, skipping or weakening any check, gate, hook, required job, review step or test (items 7 and 12), including in `scripts/check.sh`, `.pre-commit-config*`, `.claude/settings*` and hooks, `CODEOWNERS` and branch protection; dependency or lockfile changes, including Dependabot PRs; edits to the approval list, D-24, ADR-0026 or the AGENTS.md auto-merge section; and changing any decision status in this register or `docs/adr/`. New decisions may be proposed as `proposed`. For a stop-list item, say which item and why, then wait for the owner.
- **Record:** post the merge record as a PR comment per REVIEW.md, with reviewers, verdicts, head SHA and CI run. Never post an approval or an “Owner approval” comment on the owner's behalf.
- **Scope:** every open and future `main`-based PR, at a head reviewed after this approval. This replaces the earlier size, file, rate and vision proof limits and the restriction to PRs opened after approval.
- **Also stops the merge:** when the `pr-cycle` loop runs, any of its hard human-review gates (fit concern, unresolved architecture decision, `Won't fix:`/`Deferred:` trade-off, 5 rounds without converging, failed or skipped RevEngine run, human `CHANGES_REQUESTED`).
- **Precedence:** D-24 governs every agent merge; D-16's workflow-merge allowance is read through D-24's conditions and stop list. D-24 overrides any older or narrower merge rule in feature docs, READMEs, guides and skills; approvals that are not merge gates (such as accepting a new visual baseline) still apply.
- **Precedent:** D-16 and the MVP merge practice of 2026-12-10: owner SHA comments after both seniors agreed.
- **Reversal cost:** low; revert the policy text and the standing exception.
