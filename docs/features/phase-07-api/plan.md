# Plan: Phase 07 API slice, tenant-scoped Worker, D1 and honest data

Spec: [spec.md](spec.md). PR units follow the phase task table, with added
units (07-0a/b), splits (07-1, 07-4, 07-6) and guardrails moved earlier (migration guard to 07-1a, A/B suite skeleton to 07-3); proposed paths may change with the
implementation ([phase-07.md:73-84](../../../planning/src/phases/phase-07.md#L73)). Every unit is a **HARD PR**
(production code, tenancy, auth): the full cycle of codex review, a lite
OhMyBug hunt when the triggers hold, and RevEngine `/review`, with no
`SKIP_BUGHUNT` ([CLAUDE.md](../../../CLAUDE.md)). Each PR targets about 400
changed lines; generated SQL, OpenAPI JSON and client output go in a separate
commit and are counted apart. Each unit commits its failing test first and
quotes the red and green runs.

## Senior decision 1: the local D1 stand-in (recommend, then challenge)

Tests must run with no Cloudflare account, and a missing tenant filter is the
failure this phase fears most, so the stand-in has to run the same SQL the
Worker will send. Three options were checked on 2026-12-06 with `npm view`.

| Option | For | Against |
| --- | --- | --- |
| **A. workerd via `@cloudflare/vitest-pool-workers`** (what [phase-07.md:160](../../../planning/src/phases/phase-07.md#L160) names, "Miniflare") | Real workerd and Miniflare's D1; closest to production | 0.23.0 peers `vitest ^4.1.0`, and the repo runs `vitest ^5.1.1` ([package.json](../../../package.json)); it depends on `miniflare 5.20260815.0-alpha` and `wrangler 4.124.0`. An alpha engine in the gating path, a second Vitest major, and a heavy install |
| **B. `better-sqlite3` 13.x** | Mature, synchronous, fast | Native addon: needs an `allowBuilds` entry and a compile or prebuilt download per CI image ([pnpm-workspace.yaml:7-9](../../../pnpm-workspace.yaml#L7)); one more lifecycle script to trust |
| **C. `node:sqlite`** (built in; repo requires Node 24.3 to 25, [package.json](../../../package.json)) | No dependency, no release-age question, no native build; same SQLite family D1 uses | Experimental status and a possible warning on Node 24 (inferred; confirm on the pinned Node); its SQLite version and compile options differ from D1's |

**Recommendation: C as the gating stand-in, plus A as a parity
job in its own workspace package; see [workflow and governance](#workflow-and-governance) for its gates.** The stand-in is a small
`packages/testing/src/d1.ts` class implementing the `D1Database` surface
that `drizzle-orm/d1` calls (`prepare`, `bind`, `first`, `all`, `raw`, `run`,
`batch`, `exec`), so the production Drizzle driver and the exact SQL text
run unchanged. Fidelity is checked three ways, none needing an account:

1. **Stand-in rules, tested.** It rejects what D1 rejects: more than the
   documented bound parameters per statement, more than the documented
   queries per invocation, and statements over the documented size
   (values taken from the [D1 limits page](https://developers.cloudflare.com/d1/platform/limits/)
   when 07-0a is written; inferred until then). D1 has no interactive
   transactions, so the stand-in also rejects `BEGIN`, `COMMIT`,
   `ROLLBACK` and `SAVEPOINT` text, and the Drizzle `transaction()` method
   fails with a clear error; `batch` is the only atomic path, and it is
   atomic (one failed statement rolls the whole batch back). `meta.changes`
   and `meta.last_row_id` are populated, and so are `meta.rows_read` and
   `meta.rows_written`, because 07-12 reads them. Foreign keys are enforced.
   A test per rule, red first.
2. **Parity run, required evidence.** `tools/d1-parity` is its own
   workspace package (own `package.json`, own Vitest 4 pin, or a standalone
   workerd harness if the pool still conflicts), outside the root
   `vitest.config.ts` projects. The offline command
   `pnpm test:parity` supplies **required PR evidence**: its passing
   output is quoted in 07-0b, 07-1a, 07-1b, 07-2, 07-4b and 07-4c, and in any
   later PR that changes migrations, isolation or write paths. It runs the
   generated migrations, real Worker routes through workerd, the rollback and
   zero-row cases, and the timezone tests, then compares result sets with the
   stand-in. One case set serves both Vitest majors: the cases live in
   `packages/testing/src/cases/` as plain async functions that take a
   D1-shaped handle and a fixture set and return values or throw, with no
   `vitest` import. The root Vitest 5 project wraps each in `it()`, and the
   parity package (Vitest 4 or the standalone harness) wraps the same
   functions, so the two runs cannot drift. The approved cadence is in
   [workflow and governance](#workflow-and-governance).
3. **Remote smoke, human-gated.** One run against a staging D1 after the owner
   creates it (human-todo). Until then no claim of D1 fidelity beyond 1 and 2
   is made.

Why C as the main stand-in: a peer conflict with the repo's Vitest and an alpha
Miniflare dependency motivated a separate parity package. A native build for
a test double buys nothing over C. The
cost of C is that SQLite version drift between Node and D1 can hide a
syntax difference, which check 2 exists to catch. **If the parity job finds a
divergence the stand-in cannot model, escalate for a gate change.** This
decision is flagged for senior review before 07-0a merges, because every later
unit stands on it.

## Dependency pins and the release-age policy

No `minimumReleaseAgeExclude` entry is allowed. Pick the newest version that
installs without one, and pin it exactly. Candidates recorded 2026-12-06
(recheck with `npm view <pkg> time` and a clean `pnpm install`, because the
policy value is not stored in the repo):

| Package | Candidate | Note |
| --- | --- | --- |
| `hono` | 4.13.23 (published 2026-11-26) | stable line, `>=4.10.0` satisfies zod-openapi |
| `drizzle-orm` | 0.45.4 (2026-10-08) | stable, not the 1.0.0-rc line ([phase-07.md:65](../../../planning/src/phases/phase-07.md#L65)); exact pin |
| `drizzle-kit` | 0.31.x (age not checked) | pin the newest that passes the policy |
| `@hono/zod-openapi` | 1.6.x (age not checked) | peers `zod ^4`, matching [core](../../../packages/core/package.json) |
| `jose` | pick a release older than the window | latest tag changed on 2026-12-05, likely too new; use the previous minor if needed |
| `openapi-typescript`, `openapi-fetch` | 7.13.0, 0.17.0 (age not checked) | client generation |

If a candidate is too new, step down one release; never add an exclusion.
Dependency changes are their own commit with the lockfile diff.

## PR units

| PR | Depends on | Files | Tests that prove it | Risk | Review tier |
| --- | --- | --- | --- | --- | --- |
| 07-0a | Phase 05 (testing package, Vitest) | `packages/testing/src/d1.ts` and tests (about 300 lines); `drizzle-orm` exact pin (`drizzle-kit` is pinned in 07-1a, where migrations first need it) | Stand-in unit tests, red first: bound-parameter, query-count and size limits reject; `BEGIN`/`COMMIT`/`SAVEPOINT` and `transaction()` rejected; batch rollback atomic; `meta.changes`, `rows_read`, `rows_written` filled; foreign keys on | A stand-in looser than D1 gives false green | HARD (decides what "tested" means); senior decision 1 reviewed first |
| 07-0b | 07-0a | `packages/testing/src/cases/` (plain-function case set), `tools/d1-parity/`, root script `test:parity` (about 300 lines) | The same cases run under Vitest 5 on the stand-in and under the parity package; red: a deliberately loosened stand-in rule is caught by a case; passing `pnpm test:parity` output recorded; parity was a manual required-evidence gate at 07-0b; the owner later approved path-filtered and weekly CI runs (2026-12-08) | Peer conflict or alpha miniflare in the parity package; the two runners drifting | HARD |
| 07-1a | 07-0b | `packages/db/package.json`, `src/schema/` for `destinations`, `places`, categories, `media`, `editor_roles`, `content_audit`, `migrations_log`; `drizzle.config.ts`; `drizzle-kit` exact pin (newest version that installs without a release-age exclusion); `tools/migration-guard/` and `pnpm check:migrations`; fixture destination `timeZone`; `drizzle/*.sql` generated in a separate commit | Red: insert a place without `source`, `checked_at` or `license` is rejected; destination without timezone rejected; `UNIQUE(destination_id, slug)`; media referencing a place of another destination fails the composite FK; the guard fails on `CREATE VIRTUAL TABLE` in varied case, whitespace and after a comment, naming file and line; SQL snapshot hash; parity output | Provenance nullable; composite keys forgotten; a guard that arrives after the first migration | HARD |
| 07-1b | 07-1a | `src/schema/` for `boat_schedules`, `tide_observations`, `tide_fetch_status`, `local_services`, `guides`, `trails` (about 300 lines); generated SQL separate | Red: each table has `destination_id` and the composite keys; `local_services` rejects a published contact without both consent flags; validity window rejects `validUntil` before `validFrom`; parity output | Schema growth toward the legacy 23 tables | HARD |
| 07-2 | 07-1b | `packages/db/src/{repository,destination-id,context}.ts`; `tools/eslint-rules/db-boundary.mjs` and tests; `eslint.config.js`; `lint:db-boundary`; rename the fixture-key type to `FixtureDestinationKey` | Red: A/B seed and zero cross rows from every method; get-by-id across destinations is not found; same slug in both destinations resolves per destination; `resolveEditorRole(db, email)` is the single audited exception to `forDestination`, with its own test that it returns roles only and no content; rule tests for a planted `drizzle-orm/d1` import, `env.DB`, `env["DB"]`, `const { DB } = env`, passing `env` to a helper, a re-export, a dynamic import, a package subpath import and a `D1Database` type, all outside `packages/db` (fail) and inside (pass); a type test that `DestinationId` cannot be built from a string; **the destination write path calls `destinationRowSchema` (`packages/db/src/validators.ts`) and rejects a locales array the CHECK cannot judge, such as an unknown or duplicate element**; parity output | A method that forgets a filter; the rule evaded by an indirect path; the binding handoff (below) | HARD |
| 07-3 | 07-2 | `apps/api/package.json`, `src/{app,envelope}.ts`, `src/middleware/{request-id,cache,error}.ts`, `src/routes/v1/meta.ts`; **route table and A/B suite skeleton** (`apps/api/src/route-table.ts`, `test/tenancy/enumerate.test.ts`) | Red: `/v1/meta/build` shape and `unknown` when bindings absent; unhandled throw gives a 500 envelope with no stack or SQL; request id echoed and bounded; cache header per route class; the enumerator fails when a mounted route has no tenancy row; error-code list present | Envelope drift; leaking an error message | HARD |
| 07-4a | 07-3 | `packages/contracts/src/{envelope,destination,place}.ts`; `routes/v1/{destinations,places}.ts`; locale resolver reusing `resolveContent`; A/B rows for these routes | Red: contract parse of each response; draft is 404 on public list and detail; field-level fallback and `machineTranslated`; unsupported locale 400; Serra place absent from Cotijuba list; same slug in both destinations returns the right one; cache key varies by locale | Fallback applied silently; draft leakage by slug | HARD |
| 07-4b | 07-4a | `apps/api/src/{clock,boats}.ts`, `routes/v1/boats.ts`, `packages/contracts/src/boats.ts`; A/B rows | Red property tests with an injected clock: 21:30 local on 31 Dec, 21:00 crossings, inclusive validity edges, weekday mask in the local day, midnight rollover; Serra returns an empty list with `data_available: true`; parity output with workerd `Intl` | Timezone off by one (legacy #64) | HARD |
| 07-4c | 07-4b, 07-1b | `apps/api/src/tides.ts`, `routes/v1/tides.ts`, `packages/contracts/src/tides.ts`; reads `tide_fetch_status` from 07-1b; A/B rows | Red: no covering series gives `data_available: false` and `no_series`; stale gives `stale` and `last_good_fetch_at`; `provider_failed` from a status row; no points from another day; short max-age on unavailable responses; parity output | Honest-state regressions (legacy #62) | HARD |
| 07-4d | 07-4c | generated `packages/contracts/openapi.json`, `packages/api-client/`, generator scripts (generated output in its own commit) | Regenerated OpenAPI equals committed; client type test fails when a route or response type drifts; neither package imports `packages/db` or Cloudflare types | Hand edits to generated files | HARD |
| 07-5 | 07-3 (D-09 approved) | `apps/api/src/auth/access-jwt.ts`, `middleware/auth.ts`; role lookup uses 07-2's `resolveEditorRole`; no schema change (`editor_roles` is owned by 07-1a) | Red with a local key pair and in-memory keyset: valid token passes; missing, tampered, wrong audience, wrong issuer, expired and not-yet-valid all 401 with identical bodies; **alg confusion**: a token with `alg: none`, an HS256 token signed with the public key text, and an RS256 token with an unknown `kid` or a `kid` that does not match the key are all 401; clock tolerance is 60 seconds and a token 61 seconds expired is 401; unknown email 403; role A on destination B 403 with a logged denial holding no token; missing config fails closed; the principal is set only by middleware and is read-only for handlers; parity output | Forged or skipped verification; trusting a destination header; skew handling; the real audience and team are unknown until the owner acts | HARD (auth); owner approves auth changes ([APPROVAL-LIST.md:11](../../security/APPROVAL-LIST.md#L11)) |
| 07-6a | 07-5, 07-4a | `routes/v1/admin/places.ts` (create, update, protected draft list and detail); repository write methods; audit-in-batch helper; A/B rows | Red: create gives draft plus audit row in one batch; a failing audit insert rolls the place back; stale `version` gives 409 and no audit row; a zero-row update gives 404 and no audit row; a body carrying `destination_id` is rejected; Serra editor 403 on Cotijuba by id and slug; a denied write leaves rows and audit table unchanged; drafts visible only to roles of that destination; parity output | Audit row on a no-op; partial write; owner field mutated | HARD |
| 07-6b | 07-6a, 07-4a | `routes/v1/admin/{publish,media}.ts`; contact-consent guard; A/B rows | Red: publish without provenance 422; unpublish hides the place on the public route; media without license 422; **media registered in A against a B place id is refused** (composite FK and route check); contact hidden unless both flags; translation edit semantics for `machineTranslated`; parity output | Contact data published without consent; cross-tenant foreign id | HARD |
| 07-9 | 07-4c | `apps/api/src/ingest/{provider,fixture-provider,job}.ts`, `src/scheduled.ts`, cron-offset helper | Red: labeled fixture rows; a throwing provider writes failure status and leaves the prior series; invalid data rejected; no copy or interpolation on failure; an older late result never overwrites a newer series; bounded retries with an injected clock; rerunning the same window is idempotent; cron maps to the intended local time | Fabricated fallback; real provider keys in config | HARD |
| 07-10 | 07-1b | `scripts/export-d1.mjs`, `scripts/restore-drill.mjs`, `docs/runbooks/backup-restore.md` (local drill section) | Red: a drill with an altered row exits non-zero naming the table; a clean dump matches counts and checksums; the drill reopens the scratch database, runs `PRAGMA foreign_key_check` and `integrity_check`, and reads restored A and B data through the repository with zero cross rows | A drill that compares counts but not content or constraints | HARD |
| 07-12 | 07-6b, 07-9 | rows completing the route table; `routes/v1/admin/cost.ts`; repository cost counters | Red: deliberate-failure demo 1 (drop the destination filter from one query, expect a failure naming the route, then revert); counts per route per day from `meta.rows_read`/`rows_written`; an admin of A cannot read B's cost; anonymous 401 | Counters become a second data path outside the repository | HARD |

Order: 07-0a, 07-0b, 07-1a, 07-1b, 07-2, 07-3, then 07-4a, then 07-4b, 07-4c,
07-4d and 07-5 (07-5 needs only 07-3), then 07-6a, 07-6b, 07-9 and 07-10
(07-10 can start after 07-1b), and 07-12 last. Schema ownership is assigned
once: 07-1a and 07-1b own every table, including `editor_roles` and
`tide_fetch_status`; later units add no tables. The migration guard lands in
07-1a before the first migration, and the route enumerator lands in 07-3
before the first data route; each route PR adds its own rows, so no route
exists without tenancy coverage. Line budgets: each unit about 400 changed
lines, generated files counted apart.

**07-2 as built (2026-12-06).** `DestinationId` is an opaque interface with a
unique-symbol key, registered in a WeakMap at runtime (a cast forgery throws).
`resolveDestination` returns `null` for an unknown slug. Seeding lives in
`@guia-la/db/test-support` (test-only, destination-scoped), and the A/B
fixture and parity cases are `*.test-helper.ts` files so the production-source
guard in `round2.test.ts` still holds. The parity runner loads packages/db
through `tools/d1-parity/ts-resolve.mjs` (extensionless imports). The lint
rule covers apps/ and packages/ (not tools/), exempts packages/testing, and
takes `checkEnv: false` for the Expo app. Review round (2026-12-06): handles
record the issuing db; `resolveEditorRole` throws past 100 roles and
`resolveEditorRoleFor(db, email, slug)` is the 07-5 lookup; the rule resolves
paths against `packages/db` and is deliberately over-strict in apps/**: only
`apps/api/src/index.ts` may touch `env`, only as the direct argument of a
`createRepositoryContext` proven (scope analysis) to come from
`@guia-la/db`; apps receive `{ repo }`.

The lint rule is defense in depth: best-effort static analysis that cannot be
perfect. The structural guarantee is that the Worker entry creates the
repository context once and the Hono app only receives `{ repo }` as its
bindings. Any new route that reads bindings fails review. Round 2 of the review
added: `.mts`/`.cts` coverage in every lint config, handlers in the entry must
be inline with plain identifier parameters (a handler referenced by name, a
rest, destructured or defaulted parameter, or `arguments` is rejected),
renamed and computed destructuring of `env` and `DB`, and a computed
non-literal key is rejected when the object is `c`, `ctx`, `context`,
`bindings`, `env`, `globalThis`, `self`, `window`, any `.env` or `.var`, or the
target of `Reflect.get/has/set/getOwnPropertyDescriptor`. Ordinary indexing such
as `rows[i]` is not flagged.

**07-3 as built (2026-12-06).** Hono 4.13.23 (exact, no exclusion edit). The
db-boundary rule bans a Hono `Bindings` type in apps/**, so `ApiEnv` declares
only `Variables`; the entry passes `{ repo }` as the untyped fetch env and
07-4+ read it through one accessor. `@guia-la/contracts` holds the envelope
schemas and the error-code list; the six-locale error catalogs live in
`apps/api/src/i18n/error-codes.<locale>.json` (non-en flagged
`machineTranslated` in `error-codes.meta.json`). Credentialed requests
(Authorization, Cookie, Cf-Access-Jwt-Assertion) never get a public cache
class; every non-2xx is `no-store`. Review round (2026-12-06): public classes
send `Vary: Authorization, Cookie, Cf-Access-Jwt-Assertion`; a route that never
calls `cache()` is `no-store`; the route table tracks method ALL (only the
`/*` middleware path is exempt) and rejects duplicate rows; non-Error throws
are normalized by `normalizeThrown` and the entry; the error log carries a
fixed category only; other 4xx `HTTPException`s keep their status; 405 only
when the path exists and the method (HEAD as GET) is not served.

**07-4a as built (2026-12-06).** Public reads: `GET /v1/destinations/:slug`,
`.../places` (`?locale=&category=&limit=`), `.../places/:placeSlug`. Repository
access is one accessor, `apps/api/src/context.ts` (`repoOf`, `scopeOf`): the
db-boundary rule bans any `.env` read in apps, so the entry now builds
`createApp({ repo })` per request and a middleware sets the `repo` variable.
Only `status='published'` rows with default-locale text are served; an
unservable row is 404/omitted. Locale is `?locale=` only (must be one of the
destination's locales, else 400 `unsupported_locale`; a malformed or repeated value
is 400 `bad_request`). **Accept-Language decision (senior review):** when
`?locale=` is absent the header picks the first supported tag by q (exact tag or
bare language, q=0 dropped), else the destination default, never an error;
`?locale=` wins. `Vary: Accept-Language` is sent on the two place routes only,
so the edge cache key varies by header there; the destination and meta routes
do not depend on it. Wire keys follow the spec (snake_case, `machineTranslated`
as spec req. 4 writes it). A row must have a valid default-locale entry before
any translation is served; ineligible or contract-violating rows are omitted
and never displace eligible ones (the list pages on, at most 10 pages). Unknown or repeated query
parameters are 400 so a cache key cannot be varied for free. `places.list`
gained a `categoryId` filter in `packages/db`. Deferred: a categories route
(the spec lists none) and Accept-Language negotiation.

**Binding handoff.** The Worker entry calls `createRepositoryContext(env)`
exported from `packages/db`, the only module that reads `env.DB`. `apps/api`
receives the repository context and never the binding, so the lint rule has
nothing to allow in app code. Tests build the context from the stand-in
through the same function.

## Pending follow-up units

- **Published-place PATCH eligibility (07-6 follow-up; pending D-27).** Update
  the admin PATCH route and repository write path to enforce
  [D-27](../../../planning/decisions.md#d-27-phase-07-api-choices-settled-by-senior-agreement).
  Red-first regression tests must reject edits that make a published place
  ineligible or violate consent, with no mutation or audit row; valid edits
  still succeed for same-destination editors (D-28, if approved, limits this to
  the creator and admins). Concurrency tests must race an
  eligibility-changing write against PATCH and prove the versioned mutation
  cannot commit an invalid resulting row; run the shared case on workerd parity.

## Built follow-up units

- **Field-level translation review (07-6b follow-up).** As built, admin PATCH
  accepts `reviewed_fields` by locale and keeps `reviewed` for whole locales.
  Place content JSON stores field flags for mixed reviews, and public reads
  use the flag for each field. Legacy entries use the locale flag for both
  fields. The existing JSON column requires no migration.

## Workflow and governance

The phase page names `.github/workflows/api-tests.yml`
([phase-07.md:160](../../../planning/src/phases/phase-07.md#L160)). Any new or edited workflow needs a recorded
owner approval. The units run under the existing `pnpm test` and `pnpm lint`
in the Fast gate. The owner approved the CI gates on 2026-12-08: `pnpm
test:parity` is now a path-filtered step in `ci.yml` (every push to main; on a
PR only when D1 paths, SQL, the lockfile or workspace file, `ci.yml` or `scheduled.yml`, or a
`package.json` pinning a workerd runtime changes), and `scheduled.yml` runs it
weekly on main together with `pnpm backup:drill:demo` (which arrived with PR
#77) and runs `pnpm deps:check` daily. Merging migrations, isolation or
write-path changes still needs a recorded passing `pnpm test:parity`;
reviewers check the quoted output.

## Human items

Recorded in [docs/human-todo.md](../../human-todo.md), section Phase 07.

## Risks

| Risk | Mitigation |
| --- | --- |
| A stand-in looser than D1 gives false green | The three fidelity checks above; parity job; no D1 fidelity claim until the remote smoke runs |
| A version too new for the release-age policy | Step down a release; never exclude; recheck at install |
| One missed filter leaks a tenant | Repository-only access, the lint rule, the enumerating A/B suite and the deliberate-failure demo |
| PRs overrun 400 lines | Pre-split 07-4 and 07-6; generated output in its own commit |
| Access audience and team unknown | Verifier takes them from bindings, tests use a local key pair; the real values are an owner step |
| Role design inside D-09 is contested | Flagged in intent.md for the owner; the verifier and role lookup are separate modules so the choice can change |
| Ingestion "helpfully" backfills data | Explicit no-fabrication tests in 07-9 and 07-4c |
| Public reads are not abuse-bounded at $0 | Edge cache (Cache API keyed on the normalized URL, locale included, no cookies), freshness-bound max-age, short TTL for unavailable responses; the Free-plan daily limit is an open measurement |
| Parity run skipped because it is manual | Required evidence in the PR body for the listed units; reviewers reject a PR without it |
| A forged JWT through algorithm confusion | Pinned RS256, `kid` match, red tests for `none`, HS256 and unknown `kid` |

## Verification

Before reporting any unit done, run `./scripts/check.sh` and `pnpm check`
and paste the output ([AGENTS.md](../../../AGENTS.md)). Never write "passed"
without a run. Each PR body quotes: the commit SHA of the red test commit, the
expected assertion failure from the red run (not a compile error), the green
output, the `pnpm test:parity` output where required, and for 07-2, 07-3 and
07-12 the deliberate-failure evidence. Evidence for the gate: the tenant A/B
report, the restore drill output with matching counts, and the unavailability
tests. Staging screenshots and the R2 backup object stay unchecked until the
owner completes the human steps.

**07-4b as built (2026-12-06, after the senior review).**
`GET /v1/destinations/:slug/boats/next?limit=` (1..20, default 5). There is no
`at` parameter: it is an unknown key and a 400; time comes only from the
injected clock (`clock.ts` `instantOf`), read AFTER the repository reads, so
the answer, `generated_at`, `valid_until` and max-age all describe the moment
of the response (a test clock that advances during the read proves it). Pure
logic in `apps/api/src/boats.ts`, local conversion through
`Intl.DateTimeFormat` with the destination zone. Decisions:
- Exceptions are `{date, kind: added|cancelled, departures?}`, at most 400 per
  row (more is a malformed row, dropped and logged), indexed by date once per
  request. A cancelled date without times cancels the day; an added date needs
  times; an added date outside the validity window is ignored.
- `localInstant`: a wall time that happens twice (DST overlap) resolves to the
  EARLIER instant; one that does not exist (DST gap) is skipped and logged with
  the fixed category `nonexistent_local_time`.
- Work is bounded: `WORK_BUDGET` (100,000) schedule-day evaluations per request;
  the 14-day listing horizon is never reduced by it, only the 366-day search for
  `next_service_date`.
- Row cap: 1000 published schedules per destination (10 pages of 100). If more
  exist the answer is `data_available: false, reason: schedule_invalid` with a
  `truncated` log, never a list from the first 1000. A malformed row is dropped;
  if every row is malformed the answer is also `schedule_invalid`.
- Expired: every schedule ended before the local day, or the last valid day is
  today, nothing is left and no later service exists, gives `schedule_expired`
  with the latest local end date. No schedules is an empty available list.
- `meta.valid_until` is the first listed departure or the next local midnight,
  whichever is sooner. The cache middleware reads `maxAgeCap` so max-age is
  never larger than the seconds left (none left is `no-store`); unavailable
  answers cap at 15 s. `limit` is in the URL, so it is part of the cache key.
- Legacy #64: the trap pin moved from `packages/core/src/transport.ts`
  (`nextDeparture`) to `apps/api/src/boats.ts` (`nextDepartures`); the
  guard in `packages/testing/regressions` is active (traps.md).

**07-4c as built (2026-12-06, after the senior review).**
`GET /v1/destinations/:slug/tides` (the path the spec names; there is no
`/today` suffix: the day is always the destination's local day from the
injected clock). No query keys at all: `day`, `at`, `limit` are 400.
Pure logic is `resolveTideDay` in `apps/api/src/tides.ts` (legacy #62 pin,
retargeted from `packages/core`; guard active). Decisions:
- **Local date key.** Points are chosen by their local DATE in the destination
  zone (`Intl`), checked within 3 h of the day's instants, so a day around a
  repeated hour (America/St_Johns 2009-11-01 has two midnights) never takes a
  point of another date. Validity is capped at `nextLocalDateChange`
  (`boats.ts`): the next local midnight or an earlier UTC-offset change.
- **Covering.** The window holds the day: `valid_from <=` day start and
  `valid_until >=` day end - 1000 ms. `valid_until` is inclusive at second
  precision (a series ending 23:59:59 local covers that day; noted in the db
  schema and the contract). Only the NEWEST covering fetch is a candidate and
  an older fetch never replaces it. Rows with `fetched_at` after the response
  instant are excluded before ranking (also in the repository query).
- **States.** `provider_failed`: the covering series' source status is
  `failed` (it is never served as fresh; the owner may later relax this to an
  available payload carrying `last_fetch_failed: true`), or nothing covers and
  an involved source is `failed`. `stale`: the covering series' status is
  `stale`, it was fetched more than 7 days before the response, or it has no
  point on the local date; with nothing covering, a series that started before
  the day ended but does not cover it (ended before, ended inside, or starts
  inside the day, a partial day), or a `stale` status. `series_invalid`: rows
  were read but every one is malformed (`tidePointsSchema`, more than 5000
  points, bad window; each is dropped and logged `contract_violation` /
  `tide_series`). `no_series`: everything else. The spec lists three reasons;
  `series_invalid` is the fourth, as `schedule_invalid` is for boats. The
  unavailable payload has no `points` key.
- **Diagnostics scope.** Statuses come from the sources of the series rows
  involved, each by `tideFetchStatus.bySource` (never the first 100 listed);
  only with no series at all is the status list read (any failed status is
  `provider_failed`). `last_good_fetch_at` is `last_success_at` and is kept
  in every unavailable branch where one is recorded; a stale series with no
  status row falls back to its own `fetched_at`.
- **No series-count outage.** The repository answers `coveringDay` directly
  (newest 5 fetches, `fetched_at` not in the future); `window` (5) and
  `endedBefore` are read only when nothing covers, to say why. Cadence
  assumption: ingest (07-9) writes one series per fetch window, a few per day
  per station at most, so the newest covering fetch is always among the newest 5.
- **Clock.** Read to pick the day, after the reads (the answer instant), and
  after the answer is built (cache lifetime is measured from there). If the
  local date differs between any two reads the work is redone (3 attempts, else
  500). Cache: available answers until the earliest of date change, series
  `valid_until` and the staleness horizon; unavailable at most 15 s.
  `must-revalidate` is not added: max-age is already bounded by the seconds
  left, and the cache middleware and every route's tests pin the exact
  `public, max-age=N` string.
- `tidePointsSchema` is copied into `apps/api` because `@guia-la/db` exports
  no validators (its index and export map are pinned by tests); a db test
  checks the two agree.
- The world test helper resets the D1 invocation budget per request.
- No parity runtime case: the logic is pure and uses `Intl` like boats.

**07-4c round 3 as built (2026-12-07).** Senior review follow-up:
- Only `rows[0]` from `coveringDay` (the newest fetched_at) is a candidate.
  A malformed newest row answers `series_invalid` with `last_good_fetch_at`
  and no points; an older valid fetch never replaces it. This supersedes the
  earlier route test that expected the older row to answer, which was updated
  with the new rule.
- `resolveTideDay` accepts a covering series only while
  `valid_until >= at`. The route re-checks the answer's own `validUntil`
  (day end, series end, 7-day horizon) at finalization and re-resolves when
  the clock passed it; an expired series is never served as fresh.
- `startOfLocalDay`/`endOfLocalDay` derive the local day's first and last
  instants from the instants whose local date key matches, using UTC-offset
  segments probed with `Intl` within about +/-27 h. This fixes skipped
  midnight (Asia/Kathmandu, 1 Jan 1986 starts at 00:15), repeated hours
  (America/St_Johns, 31 Oct 2009 runs to 1 Nov 03:30Z) and
  `nextLocalDateChange`, which is now always strictly after the instant.
- `tideObservations.window` and `endedBefore` take the `fetched_at <= at`
  cutoff (optional argument, validated like the others), so fallback limits
  and diagnostic sources come from eligible rows only; future-fetched rows
  cannot hide an eligible partial series.
- `tideFetchStatus.bySource` accepts any non-empty source key the schema can
  store (the CHECK only trims for emptiness), so a stored key over 200
  characters is served instead of throwing into a 500.

**07-4c round 4 as built (2026-12-07).** Round-3 review follow-up:
- A malformed newest covering row is `series_invalid` in every case, even
  when its own fetch status is `failed`: a row that is malformed is a data
  fault, not a provider one. The route loads the fetch status of `rows[0]`'s
  own source only when something covers, so older covering rows cannot
  colour the reason or `last_good_fetch_at`. `resolveTideDay` takes
  `newestMalformed` to keep the precedence in the pure function. This
  supersedes the earlier test that expected `provider_failed` for a single
  malformed covering row with a failed status; it now expects
  `series_invalid` (still no points, still no fabricated data).
- Boats `meta.valid_until` starts from `nextLocalDateChange(now, zone)`, not
  `endOfLocalDay`: a DST fall-back at local midnight (America/Santiago,
  6 Apr 2025, 00:00 -03 becomes 5 Apr 23:00 -04) repeats an hour of the day,
  so the day end is later than the first instant the date can differ. A cache
  deadline past that instant could serve the prior day's list after the date
  changed.
- Offset changes in `boats.ts` are located to the second, not the minute:
  Africa/Monrovia's offset was UTC-00:44:30 until 1972-01-07T00:44:30Z, when
  the local date changed; the minute-rounded answer was 00:45:00Z.
- `tideFetchStatus.bySource` now validates like the schema CHECK: only
  leading/trailing SPACES (U+0020, SQLite's `trim()`) are ignored, and the
  key is looked up unchanged. A tab-only key is stored and servable; JS
  `trim()` rejected it and the route answered 500.

**07-4d as built (2026-12-07).** Generated OpenAPI and typed client:
- `packages/contracts/src/operations.ts` is the single operation surface:
  one entry per mounted public route, keyed by operationId, reusing the route
  validators and success envelopes. There is no `listDestinations`: the
  contract has only `GET /v1/destinations/:slug` (getDestination).
- `buildOpenApi()` is pure (no I/O, clock or network). Named contract schemas
  are registered under ids in a local `z.registry()` and emitted with
  `z.toJSONSchema({ target: "draft-2020-12", unrepresentable: "throw" })`;
  params/query use `io: "input"` so transformed query schemas keep their wire
  string type. `ErrorEnvelope` carries the `ERROR_CODES` enum. `$schema` and
  the fragment-shaped `$id` are stripped from `components` (draft 2020-12
  forbids a non-empty fragment in `$id`); keys are sorted, arrays keep order.
- The generator is Vitest: `pnpm api:generate` runs the OpenAPI and codegen
  file snapshots with `-u --no-file-parallelism` (serial so codegen never
  reads a half-written document). `packages/api-client/src/codegen.ts` renders
  `operations.gen.ts` (header, per-operation method/path/parameter names).
  Without `-u`, a hand edit or stale file fails `pnpm test`; an explicit
  `existsSync` assertion stops a missing file from being silently created.
- `packages/api-client` exposes `createClient({ baseUrl, fetch? })`: one
  method per operationId, path params encoded with `encodeURIComponent`,
  defined query values only, and `{ ok: true, data, meta } | { ok: false,
  status, error }`. Types are `z.infer` of the response schemas and `z.input`
  of the param/query schemas, imported type-only from contracts.
- Boundary: an ESLint `no-restricted-imports` block and
  `packages/api-client/src/boundary.test.ts` (package.json, tsconfig `types`,
  value/type-only/dynamic specifiers and triple-slash references) keep both
  packages out of `packages/db`, `apps/`, `drizzle-orm`, `@cloudflare/*`,
  `hono` and `wrangler`. Both generated files are in `.prettierignore`.

**07-4d round 2 as built (2026-12-07).** Senior review follow-up:
- The client reads the body once as text, then `JSON.parse`. A failure is
  `{ ok: false, status, error }` with the envelope's inner error, validated by
  `errorEnvelopeSchema`. A non-JSON or empty body (204 included), a body
  outside the envelope and a fetch rejection (status 0) give a synthesized
  `internal_error`; the HTTP status is always kept. A 2xx body must pass
  `OPERATIONS[id].response` before it becomes `data`. A path parameter that is
  "", "." or ".." throws a `TypeError`; any other value is percent-encoded.
- `codegen.test.ts` renders `operations.gen.ts` from `buildOpenApi()` in
  memory; only `openapi.test.ts` checks the committed JSON. `pnpm
  api:generate` no longer passes `--no-file-parallelism` (this supersedes the
  note above) and sets `API_GENERATE=1`, which skips the two `existsSync`
  assertions. It updates with `--update=all`, not a bare `-u`: vitest's
  update flag takes an optional value and would swallow the first test path,
  so `openapi.json` stopped being regenerated until a guard in
  `codegen.test.ts` caught it.
- Wire constraints: `slugSchema` is a `.regex` of core's exported
  `SLUG_PATTERN` (a slug starts and ends alphanumeric, so "." and ".." are not
  slugs), and both `limit` schemas carry `.meta({ minimum, maximum })` for the
  range the pipe enforces.
- The routes parse with `OPERATIONS[id].params` and `.query`. The boundary
  scanner uses the TypeScript compiler API and excludes only its own file by
  exact path. ESLint adds `no-restricted-syntax` for `require()` and
  `import()` of the forbidden packages, which `no-restricted-imports` does not
  read (`tools/eslint-rules/package-boundary.test.ts`).

**07-4d round 3 as built (2026-12-07).** Senior review follow-up:
- Boundary: the scanner also reads `import()` in a type (`typeof import("m")`,
  `import("m").T`) and, in a JS file, JSDoc type imports (`@type`, `@param`,
  `@import ... from`). ESLint adds a `TSImportType` selector and a
  template-literal spelling (no substitutions) for each `require()`,
  `import()` and `import()` type selector.
- Query limits: JSON Schema ignores `minimum` and `maximum` on a string, so
  the boats and places `limit` wire patterns are now the range itself
  (`^(?:0?[1-9]|1[0-9]|20)$`, `^(?:0{0,2}[1-9]|0?[1-9][0-9]|100)$`) and the
  builder moves a string's numeric range keywords into its description
  ("Integer 1 to 20."). `openapi.test.ts` compares every pattern-carrying
  query parameter with its zod field over a value set and over all digit
  strings of up to four digits.
- Error statuses: `apps/api/test/operations.test.ts` drives an independent
  probe table per operation (400, 404, and 500 with the repository or the
  clock injected as failing through the `createApp` options) and requires the
  statuses observed to equal `OPERATIONS[id].errors`.
- Client: the query argument is derived over the operation ids. A method takes
  one exactly when the registry entry declares a query schema, typed as its
  `z.input`; `getDestination` and `getTides` declare `z.strictObject({})`, so
  they now take an optional query object that no key can go in.

Round 4 (07-4d): the client type guard compares the full `Parameters<ApiClient[K]>` tuple with the params-then-query tuple derived from `OPERATIONS` (arity, optionality and extra elements are caught; three drift tests prove it). The db-boundary rule reads `TSImportType.source` before the deprecated `argument`.

**07-10 as built (2026-12-06, round 1 on 2026-12-07).** Local backup export and restore drill; no
Cloudflare resource, no migration, no `packages/db` change.
- `scripts/lib/d1-dump.mjs`: the dump is the `wrangler d1 export` shape
  (`PRAGMA defer_foreign_keys=TRUE`, tables with their rows in column order,
  `sqlite_sequence` reset and refilled, then indexes, triggers and views).
  Values are written by JS with their storage class: integers read as bigint,
  an integral REAL keeps `.0`, `-0` keeps its sign in both the literal and the
  digest tag, text doubles `'`, blobs are `X'hex'`. Text with a NUL byte is
  found in SQL (`instr(col, char(0))`, per text column) before node:sqlite can
  truncate it at the NUL, and refused as `DumpError("nul_in_text")` naming the
  table; non-finite numbers are `DumpError`s. A virtual table in the source is
  refused (`DumpError("virtual_table")`, import from the existing migration
  guard), mirroring `d1 export`. The manifest digests sorted type-tagged row
  lines under the column names, plus a sha256 of every schema object's SQL, so
  CHECK/FK/UNIQUE/index/trigger drift is caught too. Manifest maps have a null
  prototype: a table named `__proto__` is an own key, not a prototype write.
- `scripts/export-d1.mjs`: opens the source `readOnly`, runs the virtual-table
  guard, the dump and the manifest inside one `BEGIN … COMMIT` (one snapshot),
  then writes both files `0600` into a `0700` temporary directory in `outDir`
  and publishes the pair with ONE directory rename to `backup-<UTC>/`. An
  existing stamp refuses (exit 2) instead of overwriting, and a failed attempt
  removes only its own temporary directory, never a published artifact.
- `scripts/restore-drill.mjs`: `--target scratch` only (anything else is an
  input failure, exit 2), `--dump` or `--backup <published dir>` (exactly one
  `.sql`). It loads the dump with foreign keys OFF in one transaction, closes,
  reopens with foreign keys ON, scans only the restored schema for virtual
  tables (row text is not schema), requires `integrity_check = ok` and an empty
  `foreign_key_check`, compares table sets, counts, content digests and schema
  digests, then reads every repository table per destination through
  `createRepositoryContext` on `createTestD1({ filename })`, closing the probe
  handle before the scratch file is removed. `resetInvocation()` runs before
  every call group (each table page, each `media.forPlace`, each shared-key
  lookup), so a tenant with more than 50 places passes the stand-in's Free-plan
  budget. Cross rows, missing keys, over-100 tide series and any table with a
  `destination_id` column that is neither probed nor explicitly checksum-only
  (`content_audit`, `editor_roles`) are failures. Shared place slug, tide
  station and fetch source get positive (own row) and negative (the other
  tenant's id is never found) checks from the restored rows; with the A/B
  fixture option they are also checked against the seed's expected ids and
  failure reasons, so a matching dump that silently lost tenant B fails.
  Exit 0 pass, 1 verification failure, 2 input.
- `packages/testing/src/d1.ts`: `D1Options.filename` (default `:memory:`) and a
  test-only `close()`; PRAGMA stays banned and foreign keys stay on.
- `scripts/backup-drill-demo.mjs` plus root `backup:export`, `backup:drill`,
  `backup:drill:demo`. `.pre-commit-config.yaml` runs `pnpm check:migrations`
  on `packages/db/drizzle/` and `tools/migration-guard/` changes.
- Runbook: [backup-restore.md](../../runbooks/backup-restore.md) with the demo
  evidence; the documented root commands carry no `--` separator (a CLI smoke
  test runs them as documented).

**07-10 round 2 as built (2026-12-08).** Review follow-up; supersedes the
round-1 details where they differ:
- The production shared-key path (no fixture) is tested on its own: the byId
  leak, null and same-tenant wrong-id bySlug, wrong latest row and wrong
  bySource reason tests assert the scratch-derived diagnostic exactly, and
  the fixture variants assert the fixture diagnostic. A test can no longer
  pass because the other block raised the same check and table.
- The tide check compares `latest.id` with the raw row having the greatest
  `valid_from` for that destination and station (`ORDER BY valid_from DESC
  LIMIT 1`, the repository's order; the series unique index leaves no tie),
  on the default path as well.
- `scripts/backup-drill-demo.mjs` passes the A/B fixture built from
  `seedAB`/`abIds` (place, tide and failure reason), so the documented demo
  exercises the seed expectations; the runbook says so.
- The drill scans the dump for `CREATE VIRTUAL TABLE` before loading it and
  exits 2 without touching scratch, whether the module is compiled in (fts5)
  or not; the post-load schema scan is gone. `findVirtualTables` blanks
  literals, so row text (a literal newline before the words included) cannot
  trigger it.
- Scoped tables are found with `PRAGMA table_xinfo` and a case-insensitive
  column-name compare, so `Destination_ID` and generated `destination_id`
  columns are probed like ordinary ones.
- Publication tests are deterministic: the CLI reads a test-only
  `EXPORT_D1_NOW` clock, and a `beforePublish` seam creates the final
  directory after the pre-check to exercise the rename-failure branch; the
  test asserts the sentinel survives and no `.backup-*.tmp` entry remains.

**07-10 round 3 as built (2026-12-08).** The production CLI no longer reads a
clock from the environment: `exportD1` takes `now` only as an API option, and
the CLI always passes the real clock. The CLI collision test pins its clock with
a test-only `node --import` preload (`scripts/test-support/fixed-clock.mjs`,
imported only by tests) whose `Date` subclass fixes `new Date()` and
`Date.now()`; its assertions are unchanged. A test sets `EXPORT_D1_NOW` in the
child env and asserts the directory stamp and `createdAt` are the real current
time, so a reintroduced env seam fails.

Deviations from this plan, and why:
- The red test helper `exportSrc` used one out dir and a fixed clock, and one
  test exports twice; the second export hit the documented overwrite refusal.
  The helper now uses a fresh out dir per call. No assertion changed.
- The `tools` Vitest project sets `testTimeout: 20_000`: the CLI tests spawn
  Node processes. No assertion changed.
- The report's `tables` entry keeps the declared `expected: TableDigest`: an
  extra restored table is a `extra_table` failure but has no entry (the type
  has no null expected).
- Round 2: the row-text virtual-table test first wrote the words into a JSON
  column; JSON escapes the newline, so a naive `\bCREATE` scan still passed.
  It now writes a plain TEXT column (`media.attribution`) where the newline is
  literal, and the naive-scan mutation fails it.

Owner items: see [human-todo.md](../../human-todo.md), Phase 07 (R2 bucket and
lifecycle, nightly Workflow, scheduled drill approval, first remote export and
drill, virtual-table demo, quarterly witnessed drill). The gate box "Nightly
backup Workflow has produced at least one R2 object" stays unchecked.

**07-5 as built (2026-12-07).** Cloudflare Access JWT auth on `/v1/admin`.
WebCrypto only, no new dependency, injected clock and fetch.

- **Files.** `apps/api/src/auth/{access-config,jwks,access-jwt,base64url}.ts`,
  `apps/api/src/middleware/auth.ts`, `apps/api/src/routes/v1/admin/whoami.ts`;
  `createApp({ auth?: { config, keys } })`. A keyset that cannot be read and
  a missing configuration are both 401; public routes are untouched.
- **Bindings.** `ACCESS_TEAM_DOMAIN` holds the team's full origin, which is
  the token's `iss` (`https://<team>.cloudflareaccess.com`, lowercase, no
  trailing slash) and must match `^https://[a-z0-9-]+\.cloudflareaccess\.com$`.
  `ACCESS_AUD` must match `^[A-Za-z0-9]{16,128}$`. The issuer is taken whole,
  not built from a team name. `certsUrl` is the issuer plus
  `/cdn-cgi/access/certs`. Anything missing or malformed reads as null.
- **Key source (`auth/jwks.ts`).** A key is kept when it is RSA, alg RS256 or
  absent, use sig or absent, and its modulus is at least 2048 bits. It is
  imported non-extractable, verify only, from `kty`, `n` and `e` alone
  (`key_ops` and `ext` are not consulted); a duplicated kid keeps the first
  key. The fetch sends `AbortSignal.timeout(3000)`, accepts status 200 only,
  a body of at most 64 KiB read as a stream, and at most 20 keys. The cache is
  module level, per certs URL, because the entry builds a key source per
  request. A fresh hit (TTL 5 minutes) answers at once and does not wait for
  a refetch another caller started. A stale keyset or an unknown kid refetches
  at most once per 30 seconds, single-flight. A failed refetch keeps the last
  good keyset for up to one hour past its TTL, inclusive; an unknown kid stays
  unknown. No usable key at all throws `KeysUnavailable`.
- **Verifier (`auth/access-jwt.ts`).** In order: at most 8192 bytes (a
  non-string is malformed); exactly three non-empty segments of canonical
  base64url (no padding, no length 1 modulo 4, no stray trailing bits); a
  header object with `alg === "RS256"`, a kid of 1 to 128 characters, `typ`
  absent or `JWT`, and no `crit`; the key lookup; RSASSA-PKCS1-v1_5 with
  SHA-256 over the ASCII bytes of `h.p`; and only then the payload: `iss`
  exact, `aud` the string or one member of an array, `exp` a finite number
  with 60 seconds of tolerance, `nbf` (when present, a finite number) with 60
  seconds, and an email of at most 254 characters with something on both
  sides of an `@`. The email is trimmed and lowercased, the form the
  `editor_roles` CHECK stores. The 16 reasons are a closed vocabulary for the
  log; a client only ever learns 401.
- **Middleware (`middleware/auth.ts`).** `accessAuth` reads only the
  `Cf-Access-Jwt-Assertion` header and logs
  `{ category: "auth_failed", reason, requestId }`. `requireRole` validates
  `:slug` (400), then calls `repoOf(c).resolveEditorRoleFor(email, slug)`.
  No role, an unknown destination and a destination id in place of the slug
  are the same 403, logged as
  `{ category: "auth_forbidden", requestId, route, destination }` with the
  route pattern and the slug: never a token, an email or a hash. An admin
  satisfies a route that asks for an editor; the reverse does not hold. The
  principal is a frozen `{ email, destinationSlug, role }` in a module-private
  `WeakMap` keyed by the context. `principalOf(c)`, re-exported from
  `context.ts`, throws into a clean 500 when unset. It is not a request
  variable, so `c.set("principal", …)` does not compile. No destination
  header or query key is ever read.
- **Route.** `GET /v1/admin/destinations/:slug/whoami` answers
  `{ email, role, destination_slug }`, `private-no-store`. The token check is
  mounted as `ALL /v1/admin/*` (added to `MIDDLEWARE_PATHS`): an unknown admin
  path is 401 without a token, 404 with a valid one. `OPERATIONS.getAdminWhoami`
  declares errors 400, 401, 403 and 500, and is the only operation that names
  the `cfAccess` security scheme (an apiKey in the
  `Cf-Access-Jwt-Assertion` header). The client gained `getAdminWhoami`; it
  sends no credential itself, so a caller wraps the injected fetch to add the
  header.
- **Lint exception.** `db-boundary/no-raw-db` now allows `env` as the single
  direct argument of `readAccessConfig` in `apps/api/src/index.ts`, and only
  for a named import of that name whose relative specifier resolves to
  `apps/api/src/auth/access-config`. `env.ACCESS_AUD` is still rejected, as
  are an alias, a wrapper, a second argument and any other file. This is a
  guardrail change on a hard PR and needs the owner's sign-off.
- **Entry.** The entry calls `readAccessConfig(env)` and builds
  `createJwksKeySource({ certsUrl, now: Date.now })`. The source's fetch
  defaults to the global fetch, read per call: the rule takes any `fetch`
  property in the entry for the Worker handler, so the entry passes none.
- **Tests.** `apps/api/test/auth/`: the codec, the config reader, both key
  sources, the verifier against a table of refused tokens, the middleware and
  the route (byte-identical 401 bodies, 403 denials that do not reveal a
  destination, log contents, the principal), and the entry with a stubbed
  global fetch. `world()` seeds three `editor_roles` rows through
  `seedEditorRole` and exposes `token(email)` and `auth`. Ten of these tests
  were corrected in the green commit: each had a wrong expectation or fixture
  (a hand-computed vector, a token size this ring cannot sign, a fixed test
  clock where the entry or a bare `createApp` uses the real one). Re-run
  against the red sources of the red commit, the corrected tests still fail
  (214 failed, 1778 passed). No parity case was added: neither case set has a
  role-lookup case to extend.
- **Open.** The spec (requirement 6, Security) says the denial log carries an
  email hash. As decided for this unit it carries none. The spec text is
  now follows the proposal in [spec.md](spec.md#phase-07-question-proposals).

**07-5 round 2 (2026-12-07).** The senior security review's four decisions,
as built.

- **Keys come from the team's origin only (`auth/jwks.ts`).** The certs fetch
  sends `redirect: "manual"` and keeps its 3 s abort signal. A 3xx, an opaque
  redirect (`type: "opaqueredirect"`, status 0) and any response whose URL is
  set and is not the certs URL are `KeysUnavailable`: nothing reaches the
  cache. A Response that reports no URL (one built by hand, as in the tests)
  claims nothing and is read as before.
- **A refresh cannot strand its waiters.** An attempt records when it started.
  Every caller, the one that started the fetch included, waits no longer than
  the attempt's first 4 s (the fetch timeout and a second), on injectable
  timers. At the deadline it is answered as after a failed refresh: the stale
  keyset inside its hour, else 401. A caller that finds an attempt older than
  4 s evicts it and starts a new fetch. The abandoned attempt does not hold
  the 30 s cooldown, and whatever it brings back late is discarded: it can
  never replace a newer fetch's keys.
- **`waitUntil`.** `getKey(kid, waitUntil?)` hands the attempt's promise to
  the Worker's `waitUntil`, so the fetch outlives the request that started
  it. `accessAuth` takes it off `c.executionCtx` inside a try/catch: Hono
  throws when there is no ExecutionContext, and the lookup is then made
  without it. The promise never rejects, so a late failure is neither an
  unhandled rejection nor a runtime exception.
- **Email claim (`auth/access-jwt.ts`).** An email must be printable ASCII
  with no space (`/^[\x21-\x7e]+$/`) before it is lowercased, next to the
  `@` and 254-character checks. Unicode case folding can no longer turn a
  claim into a stored address (the Kelvin sign, U+212A, is a `k`) nor grow it
  past the length just checked (the dotted capital I, U+0130, is two). The
  claim is only lowercased now: of printable ASCII there is no whitespace to
  trim.
- **`aud` array.** Every member must be a string and the array must not be
  empty: `[AUD, 42]` is refused.
- **Tests.** `apps/api/test/auth/timers.test-helper.ts` (hand-fired
  deadlines) is new. `jwks.test.ts` covers the four redirect shapes, the
  deadline, eviction, the stale window under a hung refresh and the promise
  handed over. `access-jwt.test.ts` covers the newly refused tokens and a
  254-character email of every printable ASCII character. `middleware.test.ts`
  covers the 401s through the app, a folded email that is a stored editor's
  (200 before, 401 now) and `waitUntil` with and without an
  ExecutionContext; the entry test covers `waitUntil` through the Worker
  handler.

**07-5 round 3 (2026-12-07).** The senior review's one decision, as built.
It replaces the `waitUntil` bullet of round 2.

- **`waitUntil` holds one invocation, for the budget and no longer.** Only
  the lookup that starts a fetch hands anything to the Worker's
  `waitUntil`. A lookup that joins a refresh in flight hands over nothing,
  so a burst of unknown-kid requests on a refresh that hangs keeps no
  invocation alive but the one that started it. What that lookup hands over
  is the refresh raced with the attempt's own 4 s deadline, on the same
  timers as its waiters: it settles when the fetch does or at the deadline,
  whichever comes first, and never rejects. Before, every caller handed the
  attempt's promise, so each kept its invocation alive until the fetch
  ended.
- **An abandoned attempt.** A lookup that finds one older than 4 s evicts it
  as before. Its fetch carries a 3 s abort signal, so the usual cause is a
  transport that ignores the signal.
- **Tests.** `jwks.test.ts`: a burst of six unknown-kid lookups on a hung
  refresh, each with a `waitUntil` of its own. Only the first is called,
  once, and what it is given settles at the deadline. The round-2 test that
  asserted one handover per caller now asserts that a joining lookup hands
  over nothing.

**07-6a as built (2026-12-07).** Editor place writes with drafts, an
optimistic version and an audit row.

- **Migration 0002** (`packages/db/drizzle/0002_place_version.sql`):
  `places.version` INTEGER NOT NULL DEFAULT 1 with CHECK (version >= 1) on
  the column, `places.created_by` TEXT NULL (unset until 07-6b) and
  `content_audit.actor_role` TEXT NULL. No table is rebuilt. The journal
  entry and the snapshot are drizzle-kit's; the SQL is written by hand.
  drizzle-kit would rebuild `places` to add a table-level check (PRAGMA
  foreign_keys=OFF plus a `__new_` table, which D1 and the migration guard
  both refuse), so the schema declares the check at table level and 0002
  adds it on the column. The shared parity case proves workerd D1 takes it.
- **Repository** (`packages/db/src/place-writes.ts`, `place-audit.ts`; only
  inside `forDestination`): `places.create(input, actor)` and
  `places.update(id, expectedVersion, patch, actor)`. Each write is one
  batch: the mutation with RETURNING, then `INSERT INTO content_audit …
  SELECT … FROM places WHERE destination_id = ? AND id = ? AND version = <new>
  AND changes() = 1`. A failing audit insert rolls the mutation back.
  - An update reads the row first (one destination-scoped read) to merge the
    patch per locale and to name the changed columns. The UPDATE's own
    `version = ?` decides whether the write lands, so a row that moved since
    that read matches nothing.
  - The difference predicate is `column IS NOT ?` on every written column;
    content compares as `json(content) IS NOT json(?)`.
  - Zero rows changed cost one classify read: no row is `not_found`, another
    version is `stale`, the same version is a no-op (the row, `changed: []`).
  - An unknown key in an input or a patch (destination_id, created_by, id,
    status, version) is refused before any query. Every value is checked
    before any query as the database would store it.
  - `slug_taken` and `unknown_category` are read off the database's refusal
    (its UNIQUE and FOREIGN KEY constraint messages); anything else is thrown
    on. The repository parity cases show the same messages on workerd D1.
  - A committed batch whose audit statement reports no row is thrown on (a
    500): the engine misreported the mutation.
- **Audit row.** No editor identity. `editor` is the fixed marker
  `redacted`; `actor_role` is the principal's stored role. The row carries
  the route pattern, the action, the entity id, `occurred_at` from the
  injected clock, the place's own provenance, and versions and changed
  column names only: `before_summary` is `{"version":N}`, `after_summary`
  is `{"version":N+1,"changed":[…]}`. No content text, no address. No route
  reads `content_audit`.
- **Contracts** (`packages/contracts/src/admin-place.ts`). The create body is
  strict: slug (core's pattern, up to 200 characters), category_id, lat/lng,
  source, an absolute https source_url, checked_at (UTC, after the epoch),
  license and a closed D-14 locale map of complete entries. The update body
  is a positive version plus at least one field. The destination's
  default-locale entry is never machine translated: the route builds the
  body for that destination, and the OpenAPI document states the base schema
  only. The response is the stored place with its status and version; its id
  is a UUID and it serves an http source_url as stored.
- **Routes** (`apps/api/src/routes/v1/admin/places.ts`, mounted in the one
  /v1/admin app so a token is verified once): GET and POST
  `/v1/admin/destinations/:slug/places`, GET and PATCH `.../places/:placeId`.
  A UUID is read case-insensitively. Each is behind `requireRole("editor")`
  and `private-no-store`.
  - **Write guards**, after the role and before the body: `Sec-Fetch-Site:
    cross-site` is 403 (logged as `cross_site` with the route pattern); a
    Content-Type other than `application/json` is 400; a body over 32 KiB is
    400, by Content-Length and by counting what is read
    (`apps/api/src/body.ts`); text that is not JSON is 400.
  - **Errors.** 400 bad_request, 401, 403, 404 not_found, 409 conflict (a
    stale version or a slug taken) and 422 unprocessable (an unknown
    category), as each operation declares.
  - **List.** The drafts of the path's destination, in pages of 100 and at
    most 10 pages. A full last page costs one more read of a single row;
    anything past 1000 refuses the list (500 and a `truncated` log), never a
    short one.
  - **Unservable rows.** A stored row the response contract cannot serve is
    left out of the list and is 404 on its own route. Only a row written
    outside the API can be one (a non-UUID id, a partial or unknown-locale
    entry, a bad URL). Open for 07-6b: if translation edits become
    field-level, the public per-field fallback allows partial entries, and
    this read contract would have to widen.
- **Operations, OpenAPI, client.** `Operation` gains `method`
  (GET | POST | PATCH), an optional `body` and `successStatus`. The builder
  emits a required `application/json` requestBody for a write and the
  success status (201 for a create). `operations.gen.ts` carries `body` per
  operation. The client has the four methods: a write sends JSON with the
  Content-Type and takes params, body, query; two drift tests pin that.
- **Tests.** `packages/db/src/place-writes.test.ts`; three shared D1 cases on
  the real migrated schema (changes() after UPDATE … RETURNING gates the
  audit insert, a zero-row update writes none, a failing one rolls the batch
  back) and four repository cases on workerd; `admin-place.test.ts`,
  `test/admin/places.test.ts`, `places-guards.test.ts`, `body.test.ts`. The
  operations probe table and its success request carry method, body and
  headers; the A/B enumerator counts ten scoped routes.
- **Parity.** The run for this unit was taken on Node v22.22.3, the default
  on this machine, not on 24.13.0: the junior run could not execute that
  binary. 24 passed, 0 failed.
- **Resolved in round 2.** A body slug may be 200 characters while the path
  validators take 100, so a longer slug cannot be looked up by slug: admin
  bodies now use the public slug schema (100 characters).

**07-6a round 2 (after the senior review).** An update merges only from a row at the expected version, otherwise 409 before any batch. A third batch statement (a SELECT that fails on non-JSON text) aborts the batch when a place reaches its new version without its audit row; `assertAudited` stays as a second check. Audit rows copy nothing of the place: `source`/`source_url` hold the `redacted` marker and `https://redacted.invalid`. The draft list is keyset-paginated (`limit` 1..100, default 50, opaque `cursor`, `next_cursor`). Admin bodies use the public slug schema (100 characters). PATCH of a stored row the response contract cannot present is 404 before any write. The CSRF defence (JSON content type, `Sec-Fetch-Site`) relies on there being no CORS handler: adding CORS later must revisit it.

**07-6a round 3 (after the third senior review).** The batch guard is keyed by a per-write token, not by a version: `places.write_token` and `content_audit.write_token` (both nullable, added to 0002) carry a fresh server-generated id on every create and update, and the guard fails only when the place holds this batch's token and no audit row does. A non-auditing writer (a future importer) that advances the version now loses the race to a 409, never a 500, and a historical audit row naming the new version no longer stands in for a suppressed audit insert; `assertAudited` stays. The draft cursor decodes with `ignoreBOM`, so an id starting with U+FEFF round-trips. The id bound (200 characters, at most 600 bytes: `places.id` has no CHECK) is shared by the read and the write end, and a stored id outside it is a logged 500, never an unreplayable cursor. The empty page is validated against the strict list response in its test.

Round-4 evidence note (07-6a): in red commit e9872b6 the test "matches this write's audit row" failed on its assertion form (it expected a row, but a guard refusal is an error), so that red run did not demonstrate the round-3 scoping defect; green cbdd5a7 rewrote it to assert a rejection for each out-of-scope row and an empty result for the matching one. Both seniors ruled the rewritten test stronger, not weaker.

**07-6b as built (2026-12-07).** Publish state, media registration, the contact guard and translation review.

- **Routes and operations.** `POST /v1/admin/destinations/:slug/places/:placeId/publish`
  and `.../unpublish` take `{ version }`; `POST .../media` registers metadata.
  Operations `publishAdminPlace`, `unpublishAdminPlace`, `registerAdminMedia`
  (201); three route-table rows and three A/B cases, so 13 scoped routes. The
  admin write guards (JSON-only, cross-site refusal, scope, actor, place
  presentation) moved to `routes/v1/admin/shared.ts`.
- **Publish.** A transition is the audited batch of an update with the
  expected status in the WHERE. An editor may change the state of their own
  place only (its `created_by` equals their `editor_roles.id`); an admin of the
  destination may change any. The route checks the body's version first (409),
  then, for publish only, eligibility (422 unless the default-locale entry
  exists, is complete and human, and provenance is non-empty and not
  future-dated), then presentability (404 for a row the response contract
  cannot serve, as on GET). A repeat at the current version is a 200 no-op, or
  the same 404 when the row cannot be presented: no write, no audit row, no
  version bump. Unpublish makes the place 404 on the public route at once.
- **Media.** Metadata only: no upload, presign or R2 until 07-7, so
  `storage_key` is stored and nothing else. Absent or blank license/attribution
  is 422 (the contract leaves both optional for that reason). A place id of
  another destination is 404 at the route and impossible at the composite FK
  (`unknown_place`). A registration is always a draft, and its audit row
  (`entity_type` media) is in the same batch. Media has no `write_token`
  column, so its guard reads the inserted row and the batch's audit token.
- **Translation review.** The update body gains `reviewed`: locales whose
  translation the editor checked, each unique, supported, stored or sent, and
  none sent machine translated. A sent locale stores its own explicit flag
  (true raises it, false clears it); a reviewed locale the patch does not send
  is cleared; every unmentioned locale keeps its flag. Editing the default
  locale touches no other locale. The audit after summary keeps the
  field-level `changed` list and adds the changed locale codes (`locales`) and
  the reviewed ones (`reviewed`), never their text.
- **created_by.** A create stores the principal's `editor_roles.id`
  (pseudonymous, linkable); `EditorRole` and `Principal` carry `roleId`. The
  audit row still holds no identity: the `redacted` marker plus the role.
  Owner approval is in human-todo.
- **Contact guard.** `publicContact` is the one rule for phone and email
  (both flags), applied on every `localServices` read; the row keeps the
  stored values.
- **Tests.** `place-publish.test.ts`, `media-writes.test.ts`,
  `contacts.test.ts`, `admin/publish.test.ts`, `admin/media.test.ts`,
  `admin/translation.test.ts`, the A/B cases, the contract tests, and the
  probe/success tables of the operations test. Behaviour-forced updates: the
  create's `createdBy` expectation, the `EditorRole`/principal key lists, the
  A/B route count, the OpenAPI body count and update-body field list, the
  client's operation pins, and the parity helper's actor.
- **Parity.** 30 passed, 0 failed (Node v22.22.3, this machine's default;
  re-running on 24.13.0 is a human item). Two shared cases were added: the
  publish batch and the media batch, each also proving the guard rolls back a
  suppressed audit row.
- **Spec mismatch.** Requirement 4 says the API clears `machineTranslated`
  per field; the stored shape (D-14) has one flag per locale entry, so a review
  clears the entry, name and summary together. The wording needs the owner's
  decision; the code cannot clear one field alone without a schema change.

**07-6b round 1 (2026-12-07, after two senior reviews).** Decisions and accepted deviations:

- **Media insert.** `INSERT ... SELECT ... FROM places WHERE destination_id = ? AND id = ?` (as the plan said) plus the composite FK: an absent or foreign place writes zero rows and answers 404 without relying on the key; the FK stays as the backstop and its direct-insert test stays.
- **Translation flags.** The `reviewed` array is kept beside the explicit per-entry `machineTranslated` flag (the owner item about a per-field flag is already listed): a sent entry stores its flag (true raises, false clears), `reviewed` clears a locale the patch does not send, a locale both sent true and reviewed is 400, unmentioned locales are unchanged, and the audit summary keeps locale codes only (changed fields, changed locales and reviewed), never text.
- **Repeat transitions.** A repeat at the current version is a 200 no-op: the current row, no version bump, no audit row, no guard row. A row the answer cannot present is the same 404 as on GET instead.
- **Operation names.** The media operation is `registerAdminMedia`; unpublish has no 422.
- **Atomicity.** Ownership and the version are in the UPDATE's WHERE; the publish preconditions run on the row read at the body's version, and the same version guard pins the checked content. The route answers first: 409 (version differs), then 422 (publish eligibility), then 404 (unpresentable). Zero updated rows are classified by the repository in one destination-scoped reread: 404 (missing or other tenant), 403 (not admin and not creator), 409 (version differs), 200 no-op (already in the requested state), then 409 `wrong_status`.
- **Contact.** Phone and email are served only when the service itself is published, as well as consented and published by the editor.
- **Media input.** `storage_key` matches `^[a-z0-9][a-z0-9._/-]{0,254}$` (the grammar excludes `:`) with no `..`, `//`, trailing `/` or `.` segment, in the contract and the data layer. The route requires the default locale's alt text: present, non-blank (`isBlank`), machineTranslated false (422). The request schema admits an empty alt map, empty alt text and blank rights values of any length so those blank checks answer 422; a non-blank rights value keeps the 500-character cap, and the stored and response schemas stay strict.
- **Blank text.** One `isBlank` in `@guia-la/core` (empty, or only Unicode whitespace, default-ignorable characters such as zero-width space and soft hyphen, and U+2800, the empty Braille pattern) is the API's rule; the media route answers 422 for a blank rights field while a wrong type or shape is 400, and the data layer applies the same rule before a query.
- **source_url.** A URL the contract takes but the column CHECK refuses (`https://-x.invalid`) is 400, never 500: both write paths map that CHECK's refusal. The SQL CHECK and migrations are unchanged.
- **Forced test updates.** The repeat transition test moved to the no-op contract; the green-only "never raises a flag again" test was replaced by the new rule's tests; the reviewed contract tests, the duplicate-reviewed route test and the "clears only the locale" repository test follow the new reviewed semantics; the publish and A/B repository tests run as an admin because the seeded places have no `created_by`.

**07-6b round 2 (2026-12-07, after the second senior reviews).**

- **Unpresentable transitions.** The no-op path and every non-publish path answer 404 for a row the response contract cannot serve, never the 500 the no-op answer used to throw; a repository no-op after a zero-row UPDATE is handled the same way. Publish keeps 422 before that 404, so an incomplete draft is 422, and a stale version is still 409 before eligibility.
- **Translation audit.** The repository rejects a reviewed locale outside the six UI locales, and the after summary adds the locale codes whose entries changed (the field-level `changed` list is kept, text never). The route refuses a reviewed locale neither stored nor sent with 400.
- **Media input.** A trailing `/` and any `.` segment are refused in a storage key. The request schema admits an empty alt map, empty alt text and blank rights values of any length so the route's blank checks answer 422; the stored and response schemas stay strict.
- **Fixture.** The A/B repository actor is an editor again for create, PATCH, the draft fixture and media registration; the admin actor stays only for the seeded NULL-owner transitions.

**07-6b round 3 (2026-12-08, after the third senior reviews).**

- **Media alt.** Every alt entry follows the default locale's blank rule: after the default check, the route answers 422 for any entry whose text is blank (`isBlank`) before any query. A blank secondary locale can no longer reach the repository's strict shape and become a 500. The request schema still admits it (the destination's default locale is the route's knowledge); the stored and response shapes stay strict.
- **Rights length.** The 500-character rule is a union in the schema (`anyOf`: a string of at most 500, or a blank string of any length), not a refine the generated document drops. OpenAPI therefore carries the rule the wire applies: a non-blank value over 500 is 400, a blank value of any length reaches the route and is 422. This is the chosen representation (both cases hold); the contract and OpenAPI tests pin both.
- **Precedence.** Unpublish answers 404 for an unpresentable row before ownership (403) and version (409); publish keeps 409 (stale), then 422 (eligibility), then 404 (unpresentable). PATCH answers a stale version (409) before the reviewed-locale check (400); the repository keeps its version guard for concurrent writes.
- **Repository boundary.** A reviewed locale neither stored nor sent is a `RangeError` in the data layer too, not only a 400 at the route.
- **Coverage.** The repository test combining a scalar patch (`lat`) with a review pins the exact after summary (`{"version":2,"changed":["lat","content"],"locales":["pt-BR"],"reviewed":["pt-BR"]}`, `changed` in table order) and the cleared flag. The zero-row UPDATE no-op branch stays read-verified: no stub route test was added (an accepted optional gap), while the new unpresentable tests assert the write counts.

**07-9 as built (2026-12-07).** Scheduled tide ingestion: `tideIngest.storeSeries`
and `tideIngest.recordFailure` in `packages/db`, the provider boundary and its
validation in `apps/api/src/ingest/provider.ts`, the fixture adapter, the
bounded job, the cron-offset helper and the Worker's `scheduled` handler. No
migration, no schema change, no `wrangler.toml`, no provider URL or key, and no
`WeatherProvider` (the feature spec excludes weather). Decisions:
- **Cron.** `TIDE_INGEST_LOCAL` is 00:00 America/Belem, so `TIDE_INGEST_CRON`
  is `0 3 * * *` (UTC). `dailyUtcCron` samples the zone's offset at noon UTC on
  the 1st and 15th of every month over the given years and throws for a DST
  zone (Europe/Lisbon); `dailyFireTimes` proves the mapping over
  2026-01-01..2030-12-31. `TIDE_INGEST_CRON` is the hardcoded `"0 3 * * *"` so a
  cold start pays no `Intl` cost, and a test asserts
  `dailyUtcCron(TIDE_INGEST_LOCAL, 2026, 2030)` equals it. The proposal in spec.md retains
  the local time (human-todo).
- **Window.** The local day, in the destination row's zone, of
  `event.scheduledTime` - not of `now()` - so a delayed dispatch or retry
  ingests the day it was meant for: `[startOfLocalDay, endOfLocalDay)`.
  `WINDOW_DAYS` (a two-day window) from the earlier draft is dropped. A
  `handleScheduled` test with a fake clock on day D+1 and `scheduledTime` on
  day D asserts the stored `validFrom` is D's local midnight.
- **Fixture adapter.** `source` is `"fixture"`. Only the fixture points inside
  the requested window are returned, unchanged: no shifting, filling or
  interpolation. `validFrom`/`validUntil` are the requested bounds
  (`validUntil = to - 1000`, inclusive at second precision). No point is
  `no_data`.
- **Ordering.** `fetched_at` is frozen at the start of the run, before the
  first provider await, and shared by every retry. Each failure status row uses
  a fresh per-attempt instant, and a successful attempt uses its own instant
  for `last_attempt_at`/`last_success_at` (the `attemptedAt` input).
- **Supersession in SQL.** The series insert is `INSERT ... SELECT ... WHERE
  NOT EXISTS` (a newer `fetched_at` for the same destination and station skips
  it), then `ON CONFLICT (destination_id, station_id, valid_from) DO UPDATE`
  only `WHERE excluded.fetched_at > stored fetched_at AND destination matches`,
  `RETURNING id`. Empty RETURNING is `"superseded"`. There is no
  read-then-write. A random UUID id keeps a rerun from aborting on the primary
  key before reaching the series conflict. The newer-series lookup is scoped
  to the destination: a test seeds another destination with a strictly newer
  fetch on the same station and A still stores, with B unchanged. The status
  statement is gated on `changes() = 1` (the series statement runs first in
  the same batch), so a superseded late retry or an equal replay writes no
  status: a test snapshots both tables and a shared parity case proves it on
  workerd.
- **Status.** Monotonic upserts guarded on `last_attempt_at`; a success wins a
  tie and a failure needs a strictly newer attempt, so an older result never
  rewinds. The success series and its `ok` status are one D1 batch; a test
  forces the status statement to fail after the series statement and asserts
  the rejection plus both tables unchanged from their snapshots (the wrapper
  first asserts the one batch carries exactly two statements, series then
  status). A failure is one status statement and never touches
  `tide_observations`; `last_success_at` is kept. A superseded run keeps the
  failed status rows of its earlier attempts: status is one row per source, so
  the row shows the newest attempt's outcome, not a per-attempt history.
- **Retries.** 4 attempts total (1 + at most 3 retries), backoff
  1000/2000/4000 ms, a 15 s per-attempt deadline and a 120 s run budget, all on
  the injected clock/sleep/timeout. Each failure is persisted before sleeping.
  The budget is rechecked after each sleep and an attempt's deadline is capped
  at the remaining budget (tests: the oversleep case makes exactly one provider
  call; the second deadline is 1 s when 1 s remains). The provider call sits in
  a promise chain, so a non-async adapter that throws synchronously is recorded
  as `provider_error` and retried (tested). Each attempt gets an `AbortSignal`
  that is aborted on timeout only, not when the attempt settles (tested);
  `realTimers.timeout` clears its timer when the attempt settles (tested).
  `invalid_output` is terminal (tested); `no_data` is
  terminal in the job (provider-level tests only); `provider_error` and
  `timeout` retry. The provider's message is never stored, only a fixed reason
  code.
- **Validation.** Strict object; station equals the request; positive safe
  integer instants; ordered window of at most `MAX_VALIDITY_MS`; the series
  inside the requested window (`validFrom >= from`, `validUntil < to`);
  1..5000 strictly increasing points with finite heights, each inside the
  series window and in `[from, to)`. Tests cover a series starting before the
  request, one ending at its end, and a point inside the series but outside the
  request (invalid_output at the job, no write). The repository re-validates
  with `tidePointsSchema` as a second layer.
- **Tests.** A/B matrix cases for both write methods, shared parity cases (a
  write leaves B's rows and status untouched; a superseded write leaves both
  tables unchanged), and the ingest-write, provider, job and cron suites.
  `pnpm test:parity` is required evidence for a write path and is run by the
  orchestrator (19 cases passed on workerd for this round).

Deviations from the earlier plan:
- `TideProvider.fetch` is `fetchSeries`: the db-boundary lint rule reads any
  two-parameter method named `fetch` outside the Worker entry as a Worker
  handler.
- `storeSeries` takes `attemptedAt` besides `fetchedAt` (see Ordering). With
  only the frozen run-start instant, a success after failed retries in the same
  run would lose the monotonic status guard and leave `failed` with fresh data.
- `ingestStation` and `runIngest` take the event instant, so the window comes
  from `scheduledTime` rather than the clock.
- `IngestDeps.timeout(ms, signal)` takes a signal that aborts when the attempt
  settles, and `TideProvider.fetchSeries` takes an optional `AbortSignal`
  aborted on timeout: this lets `realTimers.timeout` clear its timer and lets a
  timed-out request be cancelled. The fixture provider ignores the signal.
- One red test was corrected: the different-`valid_from` supersession case
  wrote points outside its own first window, which the repository rightly
  rejected. The fixture input was fixed; the assertion was kept.

Open follow-ups: see [spec.md](spec.md#phase-07-question-proposals) for
the pending design proposals and [human-todo.md](../../human-todo.md#phase-07-api)
for cloud actions.

## 07-12 as built: tenant A/B finalization, deliberate failure, cost per destination

Built on `3d0e511` (07-6b + 07-9 merged). HEAD counts: 155 test files and
2629 tests pass (was 152 / 2553); `pnpm test:parity` passes 35 of 35 on
workerd (was 34; the new case meters a mapped read and a batch write). The
route table has 15 operations, 14 of them scoped, 9 protected.

- **Storage.** No migration and no table. `packages/db/src/cost.ts` holds a
  bounded in-memory ledger per isolate (32 days, 5000 rows), fed only by a
  metered D1 handle that `forDestination` builds. The answer says
  `scope: "isolate"` and `collecting_since`; a durable store is owner item O1.
- **Meter.** One meter per request, created in `apps/api/src/app.ts`; the
  context it puts on `c` forwards it to every `forDestination`. `metered()`
  counts `all()`/`run()` with their `meta`, answers `raw()` through `all()`
  (D1 raw rows carry no metadata and drizzle maps selects through it), and
  counts a `batch()` as one query with the sum of its results' meta. The
  scheduled entry meters its dispatch the same way and records it as
  `SCHEDULED <cron>`.
- **What counts.** Only statements run through a destination handle. The
  slug and role lookups before it (at most two queries), 401/403 refusals,
  unmatched paths and the cost route itself count nothing; a request with no
  scoped statement records no row.
- **Route.** `GET /v1/admin/destinations/:slug/cost`, admin role for the
  path's destination, `?from`/`?to` UTC days (default: the last 7 days),
  `private-no-store`, source `isolate`. It answers rows per day and route
  pattern, totals, and the collection start. No quotas: D1 quotas are
  account-wide (O4).
- **Tenant suite.** A cost A/B case with a second admin fixture for B (both
  partitions verified positively), an admin-only denial row checked with an
  editor token, a pinned Worker entry (`fetch`, `scheduled`), and counts of
  both destinations' rows and audit rows around every denied write.
- **Deliberate failure.** `tools/tenant-leak-demo` patches `mine(boat)` out of
  the boat list, runs the tenancy and repository suites, restores the file
  (also on signals), and exits 0 only when the A/B boats/next case fails and
  the tree is clean. Run twice: trap fired, file restored, no diff. No
  production hook.

Deviations from the plan as written:
- `utcDay` is exported from `@guia-la/db`: the route needs the injected
  clock's UTC day and the day arithmetic, and a second implementation would
  drift.
- `RepositoryContext` gains `costSince()`: the contract carries
  `collecting_since`, but `Repository.cost.days` returns rows only, and putting
  `since` on the Repository would add a method the A/B inventory cannot check
  as tenant data.
- `since` is the first flush that recorded something, not the first flush of
  an idle request: a 401 must record nothing.
- `raw({ columnNames: true })` throws `RangeError` instead of dropping the
  names.
- The meter-equivalence test normalizes generated UUIDs (writes generate ids)
  but covers every `CASES` method.
- The spec section went in with the route commit; this note and the owner items
  are the docs commit.

### Round-1 review (two senior reviews: Opus and sol)

Every finding was fixed; the plan.md decisions above that the reviews
overruled are superseded as follows.

- **Collection start is per destination.** `collecting_since` comes from
  `Repository.cost.read(range, at)` (`{ since, rows }`), not from a
  context-wide `costSince()` (that deviation is withdrawn): the ledger keeps
  one `since` per owner, set from the collection instant of that owner's
  first recorded flush, and eviction never moves it. An idle destination
  reports `rows: []` and `collecting_since: null` however much traffic
  another one had.
- **Refusals count nothing.** The flush is skipped when the final answer is
  401 or 403 (an ownership-denied publish reads the destination and place
  first, then refuses) and for an unmatched path, not only for the routes
  the plan listed. Spec section 10 says so.
- **HEAD is keyed as GET** (Hono answers it through the GET handler), so the
  cost route does not count a HEAD of itself.
- **Retention and caps.** The ledger's clock is the newest UTC day seen and
  never moves backward: a delayed cron flush keeps its scheduled day as the
  bucket key but records nothing once that day is aged out, and report reads
  apply retention too. `maxEntries` is per owner and never deletes the
  current day: one destination's routes cannot evict another's rows, and a
  new route key is refused when only the current day is left over the cap
  (existing keys keep counting).
- **Meter failures never decide an answer.** A `startMeter()` failure falls
  back to the unmetered repository, and the scheduled flush is guarded: it
  cannot fail a successful run or replace the ingest error.
- **The batch statement map is per metered handle**, so two wrappers over one
  binding refuse each other's statements.
- **`raw()` guard.** It refuses (RangeError) a result whose object rows hold
  fewer keys than the SELECT projects, which is what duplicate column names
  produce; a source scan keeps every join in `repository.ts`,
  `place-writes.ts`, `media-writes.ts` and `place-audit.ts` under an explicit
  field object.
- **Demo verdict.** `trap.mjs` requires a FAIL record for the exact boats
  case: the verbose reporter prints a passing case's name too, so a name
  match alone proved nothing. Its tests feed synthetic output where the boats
  case passes and another fails.
- **Meter-transparency test.** The twin database is built in `beforeEach`
  (its setup was the 5 s timeout) and both sides run with injected
  deterministic ids, instead of normalizing every UUID in the answer.
- **Denied writes.** Both destinations' place, media and audit rows are
  snapshotted by content before every denied request (401 probes included)
  and compared right after; the foreign-id 404 runs in both directions.
- Test counts after the fixes: 155 files and 2651 tests pass on the stand-in.

### Round-2 review (Opus: merge with nits; sol: changes)

Both defects are fixed; the round-1 wording they correct is superseded.

- **The collection clock is not the bucket day.** `flushMeter` takes the
  bucket instant and the collection instant separately: a cron event's
  `scheduledTime` decides the row's day, `deps.now()` is when the isolate
  collected it, and HTTP passes the request instant for both. Retention's
  high-water mark and the per-owner `collecting_since` run on the collection
  clock, so an idle isolate's first flush of an aged-out bucket records
  nothing and leaves `collecting_since` null, while a delayed in-window
  bucket is filed under its own day with `collecting_since` at collection
  time, never the scheduled time. `collecting_since` is when this isolate
  first recorded work for the destination; a row's day can be earlier (a
  delayed cron bucket).
- **The `raw()` projection guard never guesses.** It strips `--` and block
  comments outside quoted runs, reads a plain `SELECT` and
  `INSERT`/`UPDATE`/`DELETE ... RETURNING` (the forms the repository issues
  through `raw()`; every `.returning()` today runs through `batch()`, which
  does not call `raw()`), and refuses by name, instead of skipping, a `WITH`,
  a bracket-quoted identifier, a wildcard or a compound `SELECT`. Its error is
  a plain `Error`, not a `RangeError` (superseding the round-1 note): the
  routes map `RangeError` to 400/422. A full-suite survey before the change
  saw 1108 `raw()` calls, all plain `SELECT` with explicit columns, and the
  meter-transparency parity case stayed green on workerd.
- Test counts after the fixes: 155 files and 2658 tests pass on the stand-in.

### Round-3 review (Opus: merge with nits; sol: changes)

The two `raw()` guard defects are fixed, and the two nits gained tests.

- **Wildcards are refused however written.** A leading `DISTINCT` or `ALL`
  modifier is stripped before the projection is scanned, and a qualified
  wildcard is any item whose last token is `*` after a dot: `t.*`, `t . *`,
  `"t".*`. `SELECT DISTINCT * FROM t JOIN u` was the dangerous one: two
  positional values with the same result name collapse to one object key, so
  the width check passed and a column was silently lost.
- **The projection ends at its first top-level clause** (`FROM`, `WHERE`,
  `GROUP`, `HAVING`, `WINDOW`, `ORDER`, `LIMIT`; for `RETURNING`, the end of the
  statement), so `SELECT 1 AS id ORDER BY 1, 1` has width 1 and is no longer
  refused as a collision. Keywords inside quotes, identifiers or parentheses
  never end it: the scan reuses the quoting and depth tracking of the
  `findKeyword` helper.
- **The clock's monotonicity has a flush-side test**: a dated read advances the
  ledger clock to 12-10, then a flush collected on 12-08 records nothing and
  starts no collection (mutation: assigning the clock unconditionally fails
  that test).
- **The API "delayed" test is true to its name**: its bucket (2026-12-06) is
  now earlier than its collection instant (2026-12-08), with the same
  assertions (a test-only clarity fix; it passed at red).
- Mutation checks, each restored after failing: dropping the `DISTINCT`
  strip fails the `SELECT DISTINCT *`/`SELECT ALL *` cases; limiting the
  clause set to `FROM` fails the `ORDER BY`/quoted-keyword cases; assigning
  `clockDay` unconditionally fails the new clock test.

### Round-4 review (Opus: merge with a nit; sol: changes)

Both reviews found the same `raw()` guard defect: `WINDOW` was read as a
clause wherever it appeared, but SQLite does not reserve it.

- **Only reserved clause words end the projection anywhere.** `projectionEnd`
  now walks the top level word by word: `FROM`, `WHERE`, `GROUP`, `HAVING`,
  `ORDER` and `LIMIT` end it anywhere, because SQLite accepts none of them as
  an unquoted alias or column name (checked against the installed SQLite);
  `WINDOW` ends it only in clause position, `WINDOW <name> AS (` (the name may
  be bare or quoted). Otherwise `WINDOW` is a name: `SELECT 1 AS id, 2 AS
  window, 3 AS id` now has width 3 and is refused as a duplicate-column
  collapse, where the old scan cut at `window`, computed width 2 and let a
  value be lost. A name that merely starts with a keyword (`windowé`,
  `window$w`, `x$union`) is one identifier, not a keyword.
- **A differential test compares the scanner with SQLite itself.** A
  931-statement corpus (every SQLite keyword as a bare and an AS alias in
  first, middle and last position where SQLite accepts it, comments, string
  literals, quoted identifiers, nested subqueries, function calls,
  `DISTINCT`/`ALL`, qualified columns, every shape the earlier reviews raised,
  and `RETURNING` projections) must either compute exactly the real column
  count from `node:sqlite` or refuse by name; it never computes another
  number. At red (5312146) 9 cases disagreed, all `WINDOW` read as a clause,
  and the collapsing duplicate-name projections were not refused at runtime.
  Mutation: making `WINDOW` end the projection anywhere fails 7 corpus cases.

### Round-5 review (sol: changes; Opus: merge with a minor)

Both reviews found the same `raw()` guard defect: a named bind parameter was
scanned as a bare word, so `:from` (also `@from`, `$from`) ended the projection
at `from`. `SELECT 1 AS id, 0 + :from AS x, 3 AS id` projects three columns,
two named `id`; a width of two let the collapsed `all()` row through with a
value lost.

- **The scanner is one tokenizer.** `projectionEnd`, `findKeyword`, the comma
  counter, `stripModifier`, `refuseWildcard` and comment stripping all walk the
  token list of a single `tokenize()` that mirrors SQLite's token classes
  (`tokenize.c`): whitespace (form feed included; `\v` only continues a run),
  `--` and `/* */` comments, `'...'` strings with `''` escapes, `"..."`,
  `` `...` `` and `[...]` quoted identifiers, `X'...'` blobs,
  decimal/hex/float/exponent numbers, bind parameters (`?`, `?NNN`, `:name`,
  `@name`, `#name`, `$name`, including the TCL-style `$a::b(...)` whose commas
  stay inside the token) and operators/punctuation. Keyword matching (clauses,
  the `WINDOW <name> AS (` position rule, `DISTINCT`/`ALL`,
  `UNION`/`INTERSECT`/`EXCEPT`, `RETURNING`) applies only to bare identifier
  tokens; commas and parentheses count only as punctuation tokens. A run the
  tokenizer cannot classify is refused by name.
- **The corpus and a seeded fuzz cover every token class.** Every SQLite
  keyword names a `:`/`@`/`$`/`#` parameter and a `$a::keyword(1,2)` one in
  first, middle and last position and inside expressions, calls and
  subqueries; `?`/`?NNN`, blobs, hex/float numbers, doubled-quote identifiers
  and form feeds are in the corpus too. The fuzz composes 2000 statements from
  the same classes with a fixed seed and checks each against `node:sqlite`,
  skipping statements SQLite rejects.
- **The oracle is the local `node:sqlite`, an assumption about D1's SQLite.**
  The corpus and fuzz compare the guard with the SQLite build shipped by this
  machine's Node (3.51.3 under Node v22, 3.50.4 under v24), not with the SQLite
  inside D1. Token classes follow `tokenize.c` and are stable, but which
  keywords are reserved can differ between SQLite versions; a statement one
  accepts and the other rejects is outside what the test can prove.
- At red (0d10e56) the corpus had 6096 statements and 90 disagreements, the
  fuzz 144 of 2000 generated, and the named-parameter regression computed
  width 2 where SQLite projects 3. Mutation: scanning `:`/`@`/`$`/`#` as
  punctuation plus bare words again reproduces exactly those failures.

### Round-6 review (Opus: changes; sol: merge)

Six rounds of holes in a general SQL scanner ended the attempt to understand
all SQL. The tokenizer stays; the guard is now a closed whitelist grammar that
accepts only what this repository issues through `raw()` and refuses
everything else by name (`raw() ...`):

```
statement := SELECT [DISTINCT] items FROM <anything>
           | (INSERT|UPDATE|DELETE) <anything without a top-level
             RETURNING before the real one> RETURNING items [';']
items     := item (',' item)*
item      := qident ['.' qident] [AS qident]
           | '(' <balanced tokens> ')' AS qident
qident    := a double-quoted identifier ("..." with "" escapes)
```

- **Why closed.** d1-sqlite-output is only ever as wide as the projection, so
  the grammar reads the projection and nothing else: after FROM the statement
  is free text (a top-level compound SELECT is still refused, since UNION,
  INTERSECT and EXCEPT are reserved everywhere). An item is a quoted
  identifier, optionally qualified and aliased, or one balanced parenthesized
  run with an explicit quoted alias, which is one column however much SQL it
  holds. Wildcards, bare words, literals, bind parameters, operators outside
  parentheses, comments, bracket/backtick quoting, implicit aliases, a SELECT
  without FROM, WITH, and anything after RETURNING items except one `;` are
  all refused by name. Width is the item count; two equal output names are
  refused statically before execution (object keys are case-sensitive, so
  names are compared exactly), with the runtime fewer-keys check kept as a
  second line.
- **Every production `raw()` SQL fits the grammar.** A temporary logger in the
  meter (outside the commit) collected every statement the metered paths send
  through `raw()` in the packages and api suites: all are drizzle
  `select "col", ... from "table" where ... order by ... limit ? offset ?`,
  `select "id" from "destinations" where ...`, or
  `select "editor_roles"."id", ... from "editor_roles" inner join ...`.
  The `select ? as "id" ...` upsert shapes run inside `batch()`, which never
  calls `raw()`. The meter-transparency suite over every CASES method stays
  green, so no production path is refused.
- **The differential corpus and fuzz keep the same oracle** (`node:sqlite`:
  exact width or a named refusal), now mostly refusals, with
  `IS [NOT] DISTINCT FROM` atoms, a RETURNING fuzz, Opus's two scenarios and
  the grammar's own positive forms added. The oracle remains an assumption
  about D1's SQLite, as in round 5: token classes follow `tokenize.c`, but
  which keywords are reserved can differ between SQLite versions.
- At red (caa9c80) 22 of 74 cost tests failed (the old scanner accepted bare
  words, literals, comments, bind parameters, implicit aliases and trailing
  tokens, and both SQLite differential tests disagreed); green is 74/74 and
  the whole suite 155 files / 2694 tests. Mutations, each restored after
  failing a test: accepting a bare word item fails the bare-word and ALL
  refusals; dropping the static duplicate check fails the static-duplicate,
  window-alias and bind-parameter tests; dropping the trailing `;` rule fails
  the grammar-forms test.

### Round-7 review (Opus: changes; sol: changes)

Three `raw()` guard holes, each reproduced through the metered handle before
the fix. The round-6 sentence "object keys are case-sensitive, so names are
compared exactly" is superseded. None reaches a production statement: the
round-6 survey's output names are distinct lowercase column names, no SQL text
carries a NUL, and no name is an array index.

- **NUL byte.** SQLite stops reading at an embedded NUL, so
  `UPDATE ... SET x = 99 /* \0 */ RETURNING "id"` ran the update and answered
  no columns while the tokenizer read the RETURNING. `projectionWidth` now
  refuses any SQL text containing U+0000 before tokenizing; the update leaves
  the row unchanged.
- **Case-variant output names.** SQLite names an unaliased column by its
  declared name, whatever the case of the quoted reference: `SELECT "id", "ID"`
  is one key `id`, and `UPDATE ... RETURNING "id", "ID"` committed before the
  runtime fewer-keys check fired. `widthOf` compares folded (lowercase) names,
  so both are refused statically. The test at `cost.test.ts:189` that asserted
  width 2 against a made-up `{id, ID}` row was wrong and is rewritten to expect
  the static refusal on a real table.
- **Array-index output names.** `Object.values` enumerates integer-like keys
  first, in numeric order, so `SELECT "name" AS "b", "id" AS "1"` answered
  `[id, name]` with the right key count. `widthOf` refuses canonical array
  indices (`/^(0|[1-9]\d{0,9})$/` below 2^32-1); leading zeroes and 2^32-1 stay
  ordinary names.
- **Window-alias coverage.** The regression aliased the middle item as `id`, so
  it still refused when the final item was dropped. It now reads
  `SELECT "id", "x" AS "window", "id"` on a real table; the mutation that drops
  the last projection item fails it, and the old form passed that mutation.

Red (b50fcf4): 3 of 76 cost tests failed. The NUL UPDATE left `x = 99`; the
case-variant UPDATE left `x = 99` before the runtime error; the array-index
projection was accepted at width 2. Green: 76/76, full suite 155 files / 2696
tests, `pnpm test:parity` green. Mutations, each restored after failing exactly
its test: removing the NUL refusal fails the NUL test; comparing names exactly
fails the case-variant test; removing the array-index refusal fails the
array-index test; dropping the last projection item fails the window test.

### Round-8 review (Opus: changes; sol: changes)

Two more `raw()` guard holes, both reproduced through the metered handle before
the fix, and the name oracle that closes the class. For every accepted
statement it now compares the guard's output names with SQLite's real ones
(`StatementSync.columns()[i].name`), folded as the duplicate check folds them,
in order, not only the width.

- **Unaliased rowid names.** For a table with an INTEGER PRIMARY KEY, SQLite
  names an unaliased `rowid`, `oid` or `_rowid_` after the primary-key column,
  whatever text was written, any case, quoted or bare, qualified or not.
  `widthOf` used the written text, so `UPDATE t SET x = 'Y' RETURNING "rowid",
  "id"` passed at width 2, committed, then threw `raw() lost a column`; and
  `SELECT "b", "rowid" FROM z` with `z("0" INTEGER PRIMARY KEY, b)` answered the
  row reordered, because `Object.values` puts `"0"` first. `parseItem` now
  refuses an unaliased reference by name (the three names, folded); `AS
  "alias"` is the output name and stays accepted. No production SQL references
  rowid (`git grep`), so no production statement is refused.
- **Ill-formed UTF-16.** SQLite takes UTF-8, so a lone surrogate alias reached
  it as U+FFFD: `UPDATE ... RETURNING "id" AS "\uD800", "x" AS "\uDC00"` passed
  at width 2, committed, then collapsed to one key. `projectionNames` refuses
  any SQL text with a lone surrogate (a high half without its low half, or a
  low half without its high) before tokenizing; a valid astral pair is one name
  and stays accepted.
- **The oracle checks names, not only width.** `projectionNames` is exported
  for the test (the package entry does not re-export it) and the corpus/fuzz
  oracle compares the folded name lists. The corpus tables gain INTEGER PRIMARY
  KEY shapes (plain `id`, numeric `"0"`, mixed-case `"Id"`) and rowid/oid/
  _rowid_ references; the fuzz draws aliases from a Unicode pool (ASCII, BMP,
  astral pairs, lone surrogates, digits-only, `__proto__`, case variants) and
  adds rowid atoms and FROM tails. Its SELECT loop now draws 2500 statements
  instead of 2000 (the extra tables lower the valid share); the `> 1000` valid
  assertion is unchanged.

Red (da40159): 6 failed of 79 cost tests (73 passed), and every corpus/fuzz
name mismatch was rowid-family or lone-surrogate-family. Green: 79/79 cost
tests, the full suite 155 files / 2699 tests, `pnpm test:parity` 35 of 35.
Sizes: 6133 corpus statements; 1177 of 2500 SELECT draws and 633 of 1000
RETURNING draws valid in SQLite. Mutations, each restored after failing:
dropping the rowid refusal fails both rowid tests and the three oracle tests;
dropping the surrogate refusal fails the surrogate test and both fuzz oracles;
with the rowid refusal dropped, a width-only oracle passes the three oracle
tests while the name oracle fails them on the rowid mismatches.

### Round-9 review (Opus: changes; sol: merge, one nit)

The write-before-refusal class is closed structurally, not by naming more
columns. The round-8 red tally is corrected to 6 failed of 79 (73 passed).

- **`raw()` is a read path.** Every write statement (`INSERT`, `UPDATE`,
  `DELETE`, `REPLACE`), with or without `RETURNING`, is refused by name
  (`raw() guard does not support write statements: writes go through
  batch()`) before its projection is read or its SQL runs. A temporary logger
  in the meter (outside the commit) recorded the packages and api suites: 1275
  `raw()` calls, 1268 `SELECT`; the 7 others are the guard's own tests, and
  none of the 70 `RETURNING` statements went through `raw()` - all went
  through `batch()`. The `RETURNING` branch and `findTopLevelWord` are gone,
  with the tests that read `RETURNING` projections now expecting the write
  refusal; the meter-transparency suite over every CASES method stays green.
- **A double-quoted-string output name is refused.** D1 keeps SQLite's DQS
  fallback: `RETURNING "nosuch", "id" AS """nosuch"""` passed the guard (names
  `nosuch` and `"nosuch"`), D1 committed the update, and the runtime
  fewer-keys check refused the collapsed row afterwards. `checkedNames`
  refuses any output name that begins with `"` - a DQS literal's name keeps
  its quotes, and a declared column whose name holds quotes can only be
  referenced that way - so every collision path has a static name that starts
  with a quote. The runtime check stays as the second line for `SELECT`.
- **A workerd D1 parity case** (`repository: raw() refuses a write and a
  quoted output name before D1 runs them`) shows the UPDATE form above
  refused with the row unchanged, and the SELECT collision
  (`SELECT "nosuch", "id" AS """nosuch""" FROM t`) refused.

Red (3a432d5): 8 of 222 tests in the two guard files failed - 7 cost tests and
the parity case on the stand-in. Green: 78/78 cost tests, full suite 155 files
/ 2699 tests, `pnpm test:parity` 36 of 36 on workerd D1. Mutations, each
restored: accepting writes again (the round-8 RETURNING branch, DQS rule kept)
fails 7 tests including the write test, the wildcard RETURNING test and the
parity case; dropping the leading-quote rule fails the DQS test and the parity
case.

## 07-13 as built: workerd HTTP smoke of the real Worker entry

Goal: give D-04 (Workers + D1 runtime) evidence that the Hono Worker really
serves HTTP inside workerd. The gating tests exercise the app on the
`node:sqlite` D1 stand-in, and `pnpm test:parity` runs the shared D1 cases in
workerd, but neither ever loads `apps/api/src/index.ts` as a Worker. This unit
adds that run; it is local-only and offline, with no account and no deploy.

Files:
- `tools/d1-parity/workerd-http.run.ts` (new): bundles the real entry with
  esbuild (exact pin `0.28.2`, already in the lockfile through Vite; workerd
  cannot load TypeScript or extensionless workspace imports), serves it in
  Miniflare's workerd with a local D1, and asserts over the Worker's own
  `fetch`.
- `tools/d1-parity/{package.json,tsconfig.json,README.md}`: the
  `test:workerd` script, the file in typecheck, and a short README section.
- `package.json`: root `pnpm test:workerd`. `pnpm test:parity` is unchanged.
- `apps/api/test/security/route-gates.test.ts` (new): the D-13b route asserts.

The smoke's D1 gets the repo migrations through `applyMigrations`
(`packages/db/src/migrate.ts`) and a Cotijuba seed through the destination-
scoped `@guia-la/db/test-support` helpers (destination, categories, published
and draft places, a boat schedule, a tide series and status, one editor role).
`ACCESS_TEAM_DOMAIN`/`ACCESS_AUD` are dummy values with the real shapes
(`https://guia-la-smoke.cloudflareaccess.com`, a 64-character tag). Outbound
fetch from the isolate is intercepted and answered 503, so a keyset refresh
fails closed instead of reaching the network or hanging.

Tests that prove it (`pnpm test:workerd`, 5 tests, a few seconds):
- every public GET route in `ROUTE_TABLE` answers 200 for the seeded
  destination with the shared meta contract; `meta.cache` is the row's class,
  and `Cache-Control` is the exact class header (boats/tides are capped at
  what is left of the answer, so a public max-age of 1-60).
- an unknown destination is the 404 `not_found` envelope, `no-store`.
- every protected route in the table answers 401 `unauthorized` with no token
  and with a garbage token; an unknown `/v1/admin` path is 401, not 404.
- valid place writes: a create body (the shape `apps/api/test/admin/places.test-helper.ts`
  `placeBody` builds) and a versioned PATCH of a seeded UUID row, each without a
  token and with a garbage one, answer 401 `unauthorized`; the proposed new slug
  row is absent, and the target row and the destination's `content_audit` rows
  are deep-equal to their snapshot.
- a well-formed token (RS256 header, real issuer/audience) makes the keyset
  fetch; it is intercepted, and the answer is still 401 `unauthorized`.

D-13b (`apps/api/test/security/route-gates.test.ts`, 5 tests, all in
`pnpm exec vitest run apps/api`): the endpoints are enumerated from
`mountedRoutes(createApp())`, never a hand list. (a) every non-GET route is an
admin route, 401 without a token (accessAuth) and 403 for a valid token with no
role (a 500 there would mean requireRole ran without accessAuth, so the 403
proves both and their order). (b) no path outside `/v1/admin` has a segment
named `login|logout|signup|register|session|account|password|oauth|callback|me|profile`
- a guard on path names, a heuristic, not a proof that no visitor account route
exists; the admin prefix is matched on a segment boundary
(`/v1/administer/login` is not under `/v1/admin`), and a planted-route self-test
proves the check bites. (c) only `/v1/admin` treats `cf-access-jwt-assertion` as
a credential: with a token of the role the table classifies (editor, or admin
for the cost route) every admin GET answers 200 with the success envelope, a
verified token with no role answers 403 with the forbidden body, and a public
GET answers 200 with no token and with a garbage one, bodies equal except the
mandated `meta.cache` downgrade.

Mutation evidence (each change restored exactly; the tree is clean):
- dropping `requireRole` from `POST /v1/admin/destinations/:slug/places`:
  `(a) every non-GET route is behind accessAuth and requireRole` failed with
  `AssertionError: /v1/admin/destinations/:slug/places: expected 400 to be 403`.
- adding `app.get("/login", ...)` to `app.ts`:
  `(b) no visitor account path outside /v1/admin (a path-name guard)` failed
  with
  `AssertionError: a visitor account route would need a recorded D-13b change: expected [ '/login' ] to deeply equal []`.
- changing `CACHE_CONTROL["public-short"]` to `public, max-age=61`:
  `serves every public GET route of the route table with its cache class`
  failed with
  `AssertionError [ERR_ASSERTION]: /v1/destinations/cotijuba/boats/next max-age public, max-age=61`.
- dropping `r.use("*", accessAuth(opts))` from the admin mount:
  `answers every admin route 401 without the Access token, and with garbage`
  failed with `actual: 500, expected: 401`, and so did the writes and
  fail-closed tests.
- round 2 (the review findings):
  - dropping `requireRole` from `PATCH /v1/admin/destinations/:slug/places/:placeId`:
    `(a) every non-GET route is behind accessAuth and requireRole` failed with
    `AssertionError: /v1/admin/destinations/:slug/places/:placeId: expected 400 to be 403`.
  - deleting the `whoami` GET registration:
    `(c) only /v1/admin reads the Access token header as a credential` failed
    with `AssertionError: /v1/admin/destinations/:slug/whoami: expected false to be true`.
  - mounting an unauthenticated `POST /v1/x` in `app.ts`:
    `(a) every non-GET route is behind accessAuth and requireRole` failed with
    `AssertionError: /v1/x: expected '/v1/x' to match /^\/v1\/admin\//`.

Risks: the smoke runs the real clock (the entry injects none), so boats/tides
max-age is asserted as a public value within the class, not an exact one; it
covers refusal paths only, not a valid admin token over workerd (the D-13b
suite covers those roles on the stand-in); and local D1 is not staging. The
esbuild pin is the version already in the lockfile; no new package is
downloaded.

D-04 was approved by the owner on 2026-12-08; staging CPU and D1 limit
measurements remain pending.

## 07-14 as built: a plan flag (Free by default, more on Paid)

Goal: one Worker var, `CF_PLAN = "free" | "paid"`, picks the limits the API
runs under (D-23 draft, PR #80). Default `free`; a missing or unknown value
reads `free`, so a typo never unlocks paid-only behaviour. Paid-only behaviour
turns on only when `CF_PLAN` is `paid` AND the binding it needs exists. v1
works on Free: no `wrangler.toml`, no deploy and no new Cloudflare resource.

Limits (primary docs, fetched 2026-12-08):
- Workers [limits](https://developers.cloudflare.com/workers/platform/limits/):
  Free 100,000 requests/day, 10 ms CPU per request, 50 subrequests per
  request, 5 cron triggers per account; Paid 30 s CPU default (up to 5 min),
  10,000 subrequests, 1,000 cron triggers.
- D1 [limits](https://developers.cloudflare.com/d1/platform/limits/): 50
  queries per Worker invocation (Free), 1000 (Paid); 500 MB/10 GB max DB.
- D1 [pricing](https://developers.cloudflare.com/d1/platform/pricing/): Free
  5M rows read/day, 100k rows written/day.
- Rate Limiting binding
  [runtime API](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/):
  Free-plan availability is not stated, so it is treated as paid-only.

Files:
- `apps/api/src/plan.ts` (new): `CfPlan`, `readPlan`, `PLAN_LIMITS`,
  `QUERIES_PER_TARGET` (6), `SUBREQUESTS_PER_TARGET` (4),
  `STATION_WORST_MS`, `D1_ALLOWANCE_MS`, `STATION_BOUND_MS`,
  `CRON_WALL_BUDGET_MS`, `rateLimitEnabled`.
- `apps/api/src/ingest/budget.ts` (new): the attempt and run-budget constants,
  shared by `job.ts` and `plan.ts` so the cap can be derived without an import
  cycle (`job.ts` re-exports them unchanged).
- `apps/api/src/middleware/rate-limit.ts` (new): the admin write limit.
- `apps/api/src/{index,app}.ts`, `src/ingest/job.ts`,
  `src/routes/v1/admin/whoami.ts`: the wiring, including `runIngest`'s
  dispatch-wide wall deadline and its `deferred` outcome.
- `tools/eslint-rules/db-boundary.mjs`: the entry exception.
- Tests: `apps/api/test/plan.test.ts`, `rate-limit.test.ts` and
  `scheduled-plan.test.ts` (new), a `plan-sized ingest` block in
  `ingest-job.test.ts`, the entry blocks in `entry.test.ts` and
  `auth/entry.test.ts`, a block in `db-boundary.policy.test.ts`, and the
  `world()` options in `seed.test-helper.ts`.

Decisions:
- `readPlan` answers `paid` only for the exact string; `undefined`, `""`,
  `"PAID"`, `"pro"`, `1` and objects all read `free`.
- `ingestMaxTargets` is the smallest of three bounds:
  `min(floor(d1Queries / 6), floor(subrequests / 4), floor(CRON_WALL_BUDGET_MS / STATION_BOUND_MS))`.
  `STATION_BOUND_MS = STATION_WORST_MS + D1_ALLOWANCE_MS` = 77 s.
  `STATION_WORST_MS = MAX_ATTEMPTS * ATTEMPT_TIMEOUT_MS + sum(BACKOFF_MS)` =
  67 s, derived from the job constants: `job.ts` arms each attempt with
  `min(ATTEMPT_TIMEOUT_MS, budget)` and `MAX_ATTEMPTS` caps the attempts, so
  one station's attempt time can never exceed it. `D1_ALLOWANCE_MS` (10 s)
  covers one station's destination reads and the writes after each attempt;
  it is an allowance, not a measurement, and staging measurement is an owner
  to-do under D-04. Free: `min(8, 12, 10) = 8` (the old `MAX_TARGETS`, still
  exported with that value); Paid: `min(166, 2500, 10) = 10`. One target is 2
  destination reads plus at most 4 provider attempts, and each attempt is at
  most one provider fetch. The third term is the wall-time bound: a Cron
  Trigger invocation is limited to 15 minutes on both plans
  ([limits](https://developers.cloudflare.com/workers/platform/limits/)),
  `RUN_BUDGET_MS` only bounds one station's attempts, and `runIngest` runs
  targets one after another. `CRON_WALL_BUDGET_MS` is 15 min minus a 60 s
  margin for setup and the meter flush.
- The count cap is not the whole wall-time story: a station also awaits D1
  reads and writes (the failure write included), which `RUN_BUDGET_MS` does
  not count. `runIngest` samples the run start once from `deps.now()` and,
  before starting a target, refuses it when
  `elapsed + STATION_BOUND_MS > CRON_WALL_BUDGET_MS`. It uses the same bound
  as the cap, so while every station stays within it the deadline defers
  nothing the cap admitted; D1 work past the allowance can still defer the
  tail. The
  refused target and every later one are reported as
  `{ kind: "deferred", reason: "wall_budget" }` without resolving, fetching
  or writing anything, and one `ingest_deferred` log event carries the count
  only (no destination or station). A deferred target's day is skipped, not
  retried: the next dispatch is for the next day. Fast stations never trip
  it, so the free path is unchanged.
- Targets are processed in a rotated order: the run starts at
  `(UTC day number of at) mod targets.length` and wraps around, so a deferred
  tail is not always the same targets. Outcomes are returned in processing
  order, not in the targets' original order.
- Residual accepted risk: a single D1 call that hangs is not bounded by this
  code, because a D1 await cannot be cancelled. Cloudflare ends the
  invocation at the 15-minute wall limit; the targets not reached are then
  lost for that day, as with a deferral.
- The cache classes stay plan-independent: `middleware/cache.ts` keeps its
  own `CACHE_CONTROL` table and there is no `plan` request variable. A Worker
  runs before any CDN cache and has no Cache API here, so `max-age` only
  affects clients (and a proxy in front).
- Rate limiting is on only for `paid` AND a binding whose `limit` is a
  function. It is mounted on `/v1/admin` after the Access token check (a 401
  is never rate limited) and only checks write methods (POST, PATCH, PUT,
  DELETE). Key: `"editor:" + hex SHA-256` of the verified Access email
  (`crypto.subtle`, via `authenticatedEmailOf`), so neither the raw email nor
  the caller's IP leaves as a key, and there is no shared `"unknown"` bucket.
  With no verified identity (which cannot happen after `accessAuth`) it skips
  the limit. A refusal is the 429 `rate_limited` envelope; the code already
  existed, so the contract did not change. A binding error is logged
  (`category: "rate_limit"`, never the email or key) and lets the request
  through: it is an abuse control, not the authorization check.
- The Worker entry reads `env.CF_PLAN` once per invocation and passes the plan
  to `createApp` (fetch) or to `dispatchScheduled` (scheduled). `dispatchScheduled`
  merges its defaults per key with `??`, so an explicit `undefined` never
  replaces the real clock, timers or log. `CF_PLAN` and `RATE_LIMITER` are the
  only env members the entry may read directly, and only as reads: the
  db-boundary rule keeps `env.ACCESS_*`, `env.DB`, `env["CF_PLAN"]`, an alias
  of env and any write to the two members rejected, and its tests prove all of
  that.

Tests and evidence:
- Red run (tests first, saved to `.state/closeout/p07-14-red.txt`): the two
  new suites could not load their modules, the rule test failed on
  `env.CF_PLAN` and `env.RATE_LIMITER`, and the paid ingest test failed with
  `RangeError: too many ingest targets`.
- Green: `pnpm exec vitest run apps/api` 801 passed (34 files); the four
  touched suites 120 passed; `pnpm test:workerd` 5/5 with no `CF_PLAN` set;
  `pnpm check` all green (2741 tests, 158 files).
- Review fixes (red saved to `.state/closeout/fix14-red.txt`, 11 failing):
  the wall-time cap, the identity key, the read-only binding exception, the
  scheduled plan pass-through and the `??` defaults each had a failing test
  first. Green: `./scripts/check.sh` OK (2754 tests, 159 files);
  `pnpm test:workerd` 5/5.
- Second review fix round (red saved to `.state/closeout/fix14b-red.txt`,
  4 failing of 118 in the three touched suites): the dispatch deadline
  deferred nothing, the destructuring default was flagged, the nested member
  write was not, and `STATION_DISPATCH_BOUND_MS` was undefined. Green:
  `./scripts/check.sh` OK (2759 tests, 159 files); `pnpm test:workerd` 5/5.
- Third review fix round (red saved to `.state/closeout/fix14c-red.txt`,
  8 failing of 52 in the two touched suites): one per-station bound for the
  cap and the deadline, the paid cap of 10, the day rotation and a D1-write
  allowance each had a failing test first. The full check then found one
  older assertion of the 12-target cap in `scheduled-plan.test.ts`, updated
  to 10. Green: `./scripts/check.sh` OK (2761 tests, 159 files);
  `pnpm test:workerd` 5/5.

Human items ([docs/human-todo.md](../../human-todo.md)): set
`CF_PLAN = "paid"` and add the `RATE_LIMITER` binding only after the account
moves to Workers Paid; both need a recorded owner yes.
