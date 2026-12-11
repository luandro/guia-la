# Intent: Phase 07 API slice, tenant-scoped Worker, D1 and honest data

- **Problem:** The legacy app failed on content operations, not on its
  framework. A tide table stopped at 2026-06-08 with no ingestion job, boats
  ignored validity windows and used the device clock, and two live hosts had
  unclear provenance (#62, #64, #70). It also relied on 146 Supabase RLS
  policies for isolation ([phase-07.md:25-29](../../../planning/src/phases/phase-07.md#L25)). D1 has no row-level
  security, so every tenancy rule must live in API code and tests; one missed
  `destination_id` filter is a silent cross-tenant leak
  ([review.md:38](../../../planning/review.md#L38),
  [phase-07.md:21-23](../../../planning/src/phases/phase-07.md#L21)). The app today reads synthetic JSON through
  a static loader ([loader.ts:1-44](../../../packages/fixtures/src/loader.ts#L1))
  and computes nothing server-side.
- **Outcome:** a local, fully tested API slice. A visitor reads a destination,
  its places, next boat departures and tides with no account. An editor of one
  destination drafts and publishes places, and provably cannot read or write
  another destination's data. Failures are explicit: an unavailable tide feed
  returns `data_available: false` with a reason, never yesterday's data
  relabeled fresh. The proof is the tenant A/B suite, the restore drill and the
  unavailability tests with output attached, not a coverage number
  ([phase-07.md:208-209](../../../planning/src/phases/phase-07.md#L208)).
- **In scope (PR units):** 07-1 Drizzle D1 schema (pinned); 07-2 tenant-scoped
  repository and the lint rule; 07-3 Hono skeleton, error envelope and
  `/v1/meta/build`; 07-4 public read routes with `packages/contracts`; 07-5
  Cloudflare Access JWT verification and destination-scoped roles; 07-6
  editor write routes with draft/publish and audit rows; 07-9 ingestion with a
  `TideProvider` interface and a fixture provider; 07-10 backup export,
  restore drill script and the virtual-table CI guard; 07-12 tenant A/B suite
  and cost instrumentation. Also `packages/api-client`, the generated typed
  client ([phase-07.md:73-84](../../../planning/src/phases/phase-07.md#L73),
  [phase-07.md:152-153](../../../planning/src/phases/phase-07.md#L152)). This feature adds one unit the phase
  table lacks, 07-0a/b, for the test harness and parity run (see plan.md).
- **Out of scope here:** 07-7 media R2 presign, 07-8 editor console UI, 07-11
  publish-to-rebuild hook (waits for the D-03 outcome and the console), any
  real deploy, `wrangler` configuration, creating D1, R2 or Access resources
  and the Cloudflare account. Those are human-gated
  ([APPROVAL-LIST.md:15](../../security/APPROVAL-LIST.md#L15)) and are recorded
  for `docs/human-todo.md` in plan.md.
- **Affected users and systems:** visitors (anonymous reads, never a login);
  destination editors (Cotijuba and Serra, each scoped to one
  `destinationId`); the Phase 08 widgets, which consume
  `packages/api-client` and never hand-rolled fetches; agents, who add
  routes only through the repository layer; the owner, who approves auth and
  tenancy changes, the workflow edit and any spend
  ([APPROVAL-LIST.md:9,11,13](../../security/APPROVAL-LIST.md#L9),
  [phase-07.md:244-250](../../../planning/src/phases/phase-07.md#L244)).
- **Starting point:** Zod domain schemas for destinations, places, locales and
  the `resolveContent` fallback marker
  ([domain.ts:1-110](../../../packages/core/src/domain.ts#L1),
  [content.ts:1-40](../../../packages/core/src/content.ts#L1)); boat schedules
  with weekday masks and validity windows, and tide series, as validated
  fixtures ([schedule.ts:22-180](../../../packages/core/src/schedule.ts#L22),
  [boats.json](../../../packages/fixtures/cotijuba/boats.json),
  [tides.json](../../../packages/fixtures/cotijuba/tides.json)); a local ESLint
  plugin with one rule, registered in
  [eslint.config.js:51](../../../eslint.config.js#L51), where the DB-boundary
  rule fits ([index.mjs](../../../tools/eslint-rules/index.mjs)); three Vitest
  projects and a UTC-pinned host timezone
  ([vitest.config.ts:19-42](../../../vitest.config.ts#L19)). Missing: every
  package named above except fixtures and core (`packages/db`,
  `packages/contracts`, `packages/api-client`, `apps/api`), a destination
  timezone field (the fixtures carry it per boat schedule only), and any boat
  or tide fixture for Serra, which has no water journey.
- **Constraints:**
  - Everything runs and is tested locally with no Cloudflare account, token or
    secret. D-08 is a $0 ceiling and the only credential that exists is
    `CLAUDE_CODE_OAUTH_TOKEN`
    ([credentials.md:34](../../pipeline/credentials.md#L34)).
  - No `minimumReleaseAgeExclude` entries may be added. Every dependency pin
    must already be old enough, and a package that needs an exclusion is
    rejected. The value in effect is not stored in the repo
    ([pnpm-workspace.yaml](../../../pnpm-workspace.yaml) has no such key), so it
    is inferred as the pnpm 12 default; see Open questions.
  - D-04 (Workers, Hono, D1, R2, pinned Drizzle) and D-13b were `proposed`
    when written (both approved by the owner on 2026-12-08), D-09 (Cloudflare Access) and D-14 are `approved`
    ([decisions.md:55-62,87-91,108-110,112-123](../../../planning/decisions.md#L55)).
    This feature builds on D-04 and D-13b without upgrading them.
  - TDD: the failing test is committed first and its red run is quoted
    ([AGENTS.md](../../../AGENTS.md)). Each PR stays near 400 changed lines;
    generated output (migration SQL, OpenAPI JSON, the client) is committed
    in a separate commit and counted apart.
  - Every unit is a HARD PR: production code, tenancy and auth
    ([phase-07.md:19](../../../planning/src/phases/phase-07.md#L19), [CLAUDE.md](../../../CLAUDE.md)).
  - No `CREATE VIRTUAL TABLE`, no visitor account, no anonymous write, no
    fabricated or cache-relabeled data, no personal data in fixtures
    ([phase-07.md:135-146](../../../planning/src/phases/phase-07.md#L135)).
  - No workflow file, `wrangler.toml`, deploy or cloud resource in this
    feature. A new or edited `.github/workflows/` file needs a recorded owner
    approval ([APPROVAL-LIST.md:17](../../security/APPROVAL-LIST.md#L17)).
- **Open questions:**
  - **Owner:** confirm D-04 (resolved: approved by the owner on 2026-12-08;
    staging CPU/D1 measurements pending). Work proceeds on it; a redirect to Neon or Supabase via Hyperdrive
    would replace `packages/db` internals only, which the repository layer
    keeps medium-cost ([decisions.md:60-62](../../../planning/decisions.md#L60)).
  - **Owner:** confirm D-13b (resolved: approved by the owner on 2026-12-08),
    or accept that this feature adds no visitor surface either way. The API has no visitor route class, so the decision
    changes no code here.
  - **Owner:** decide where roles live. The plan keeps Cloudflare Access as
    authentication only and stores the role and `destinationId` pairing in D1
    (`editor_roles`); Access policies per destination would also work but
    put authorization outside the tests. D-09 says the roles are scoped to
    `destinationId` and the server checks every write
    ([decisions.md:89-91](../../../planning/decisions.md#L89)), so this is a
    design choice inside the approved decision, not a change to it.
  - **Owner:** the Serra timezone and a synthetic Serra boat or tide fixture.
    Serra fixtures carry no timezone today, and the phase table needs one per
    destination
    ([phase-07.md:73](../../../planning/src/phases/phase-07.md#L73)). The plan uses a synthetic value marked
    synthetic until the owner confirms.
  - **Owner:** the Cloudflare account, staging D1 and R2, an Access
    application and its audience tag, the `CLOUDFLARE_API_TOKEN`, and the
    approval of any workflow file. All are human-gated and carried to
    `docs/human-todo.md`.
  - **Inferred:** a local `node:sqlite` stand-in is enough for fast
    feedback, but only passing, recorded, offline workerd parity
    (`pnpm test:parity`) lets a PR that changes migrations, isolation or
    writes merge. The senior decision, and the deviation from the phase
    page's Miniflare-per-PR wording, are in plan.md.
  - **Owner:** keep D-04 provisional (work proceeds on it, status unchanged)
    and D-13b limited to this slice (no visitor surface here). Record the D-09
    auth and role-scope approval, and approve the audit rows that keep editor
    identity and their retention period; telemetry and personal data are
    approval-list item 13.
  - **To measure:** Workers Free daily request and D1 read limits against
    anonymous public reads. Reads at $0 are not abuse-bounded; the plan caches
    at the edge and shortens unavailable responses, but the limit and any
    rate rule are an owner decision.
  - **Inferred:** the pnpm release-age value in effect, and which candidate
    versions satisfy it. Recheck with `npm view <pkg> time` and a trial
    `pnpm install` before the first dependency PR.
  - **Inferred:** D1 limits the stand-in must mimic (bound parameters per
    query, queries per invocation, statement size). Verify against the
    [D1 limits page](https://developers.cloudflare.com/d1/platform/limits/)
    when 07-0a is written.
  - **To measure:** Worker CPU per request at fixture payload size, against the
    A3 criterion of under 50 ms p95 and the Free plan's inferred 10 ms limit
    ([phase-07.md:65,67](../../../planning/src/phases/phase-07.md#L65)). The cost counters in 07-12 give the
    row-read side; CPU needs a staging Worker and is deferred to the owner's
    staging step.
  - **To measure:** the size of each PR against the 400-line target. 07-4 and
    07-6 are pre-split in plan.md because they are the likeliest to overrun.
