# guia.la — decision register (ADR candidates)

Statuses: `proposed` (recommendation, no user decision), `validated` (spike evidence supports it, still needs user), `approved` (explicit user decision or existing project record), `rejected`.
Nothing here is `approved` except D-01, D-03, D-05, D-06, D-08, D-09 and D-11, D-14, D-15 (owner decisions, 2026-11-21/22) and D-00 and D-13a, where the master plan v0.2 / handoff states a locked user constraint; those are cited. Evidence links: [review.md](review.md), [research/](research/).

| ID | Decision | Status | Phase gate |
|---|---|---|---|
| D-00 | Platform identity: guia.la platform, Cotijuba pilot, Cotiju = legacy only | approved (handoff "locked for this planning pass") | 00 |
| D-01 | Repository, package scope, app IDs, domain: guia.la-based names; first white-label web deploy on `cotiju.app` | approved (owner, 2026-11-21); buy `guia.la` before first store release | 00 |
| D-02 | Client stack: Expo SDK 58 + Expo Router + RNW + TypeScript, official template | proposed | 02 |
| D-03 | Web rendering/SEO: Router static export + rebuild-on-publish | approved (owner, 2026-11-21); S1 must pass, else fallback to Worker share pages returns to the owner | 02 |
| D-04 | Backend: Cloudflare Workers + Hono + D1 (Drizzle) + R2 | proposed | 07 |
| D-05 | Maps: MapLibre native + web behind one contract; OSM tiles for now | approved (owner, 2026-11-21) for pilot; tile source revisited later; S6 still runs | 08 |
| D-06 | Widget exclusion scope: web/JS exclusion required; native exclusion deferred | approved (owner, 2026-11-21) | 06 |
| D-07 | Distribution: one flagship native app with destination picker; destination web profiles | proposed (strongly supported by store policy) | 10 |
| D-08 | CI/build budget: all free tiers for now (no Workers Paid, no Expo Starter) | approved (owner, 2026-11-21) | 04 |
| D-09 | Editor authentication: Cloudflare Access, configured via the `cf` CLI | approved (owner, 2026-11-21); A5 still validates the flow | 07 |
| D-10 | Offline v1: Workbox shell + public JSON on web; SQLite cache on native | proposed | 08 |
| D-11 | Licensing: MIT for code; content license separate | approved for code (owner, 2026-11-21); content open | 00/09 |
| D-12 | Legacy app: rotate leaked third-party keys; stale-data banner | proposed — owner TODO (tsk #297), outside this repo | 01 |
| D-13a | No account required to read public destination information | approved (master plan §01 lists it as intentionally avoided) | 07 |
| D-13b | No visitor accounts at all in v1 | proposed (master plan §08 lists "No public account at first" as needing validation) | 07 |
| D-14 | i18n from day one: UI in en, pt-BR, es, fr, nl, de; localized content with marked fallback | approved — owner, 2026-11-22; i18n library is chosen by a Phase 02 spike | 02 |
| D-15 | Guardrails first, TDD, AI-native SDLC artifacts (intent/spec/plan, REVIEW.md, verifier, evals) | approved — owner, 2026-11-22 | 00 |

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
- **Status:** proposed
- **Rationale:** runs on free tiers per D-08 (approved). D1 Free: about 500 MB per database, 7-day Time Travel, daily row read/write caps (inferred — verify in Phase 04). Workers Paid ($5/mo) would raise this to 10 GB/DB and 30-day Time Travel. R2 has free egress but needs a payment method on the account [research/backend-stores-starters.md §1].
- **Guardrails:** one tenant-scoped repository layer; no FTS5/R*Tree virtual tables in the primary DB (blocks `d1 export`); nightly export to R2; pinned Drizzle.
- **Alternatives:** Neon/Supabase via Hyperdrive (+$15–25/mo, RLS, PostGIS).
- **Evidence required:** A3 spike; tenant A/B test suite; restore drill.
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
- **Status:** approved — by the owner on 2026-11-21: Cloudflare Access, configured with the `cf` CLI (cf-cli skill). A5 still validates the editor flow; magic link stays the fallback
- **Options:** Cloudflare Access (one-time PIN, no auth code in app; JWT verified in Worker) vs magic link stored in D1.
- **Guardrail:** roles (`editor`, `admin`) scoped to `destinationId`; server checks on every write; visitors never authenticate.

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
- **Status:** proposed — master plan §08 marks "No public account at first" as an open decision to validate against real visitor journeys
- **Proposal:** ship v1 with editor accounts only; introduce visitor accounts only when a concrete feature needs them.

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
- **Standing approval for Phase 04 workflow PRs:** an agent may merge a Phase 04 PR that changes `.github/workflows/` when both seniors (Opus 5.5 and codex gpt-6.2-sol) say MERGE with high confidence, their verdicts are recorded on the PR, and CI is green. This does not cover secrets, deploys, branch protection, account linkage or a paid plan; each of those still needs an owner yes.
- **Reversal cost:** low; each choice is a workflow or config edit.

## D-24 — Auto-merge policy
- **Status:** proposed — the owner records approval on the PR that adds this entry; the policy in AGENTS.md is effective only once this line reads `approved` (and D-24 is added to the approved list above).
- **Decision:** an agent may merge a `main`-based PR and clean it up when it passes the AGENTS.md auto-merge bar: no governance/architecture or approval-list path (item 7 excepted as granted here), ≤250 changed lines (≤120 outside tests), ≤6 files in one workspace package, no dependency/env/migration/shared-type change, a test with a quoted red run, two seniors from different model families READY at the head, zero unresolved threads, green CI, at least one proof artifact (UI checked by the `vision_checker` role), ≤3 auto-merges a day and 2 in a row per feature slug, and no `NEEDS-HUMAN` veto.
- **Record:** the merge-comment format in REVIEW.md; the agent never posts an approval on the owner's behalf.
- **Scope:** PRs opened after approval only; the earlier stacked PRs stay owner-merged.
- **Precedent:** the Phase 04 standing approval for workflow PRs (D-16).
- **Reversal cost:** low; revert the policy text and the standing exception.
