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

**Recommendation: C as the gating stand-in, plus A as a non-gating parity
job in its own workspace package.** The stand-in is a small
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
   `vitest.config.ts` projects. Scheduling it would need a workflow, which is
   deferred, so it is not scheduled. Instead the manual command
   `pnpm test:parity`, run offline, is **required PR evidence**: its passing
   output is quoted in 07-0b, 07-1a, 07-1b, 07-2, 07-4b and 07-4c, and in any
   later PR that changes migrations, isolation or write paths. It runs the
   generated migrations, real Worker routes through workerd, the rollback and
   zero-row cases, and the timezone tests, then compares result sets with the
   stand-in. One case set serves both Vitest majors: the cases live in
   `packages/testing/src/cases/` as plain async functions that take a
   D1-shaped handle and a fixture set and return values or throw, with no
   `vitest` import. The root Vitest 5 project wraps each in `it()`, and the
   parity package (Vitest 4 or the standalone harness) wraps the same
   functions, so the two runs cannot drift. This deviates from the phase page,
   which wants a Miniflare-backed D1 on every API PR
   ([phase-07.md:160](../../../planning/src/phases/phase-07.md#L160)); the
   deviation is recorded here and needs the owner's confirmation.
3. **Remote smoke, human-gated.** One run against a staging D1 after the owner
   creates it (human-todo). Until then no claim of D1 fidelity beyond 1 and 2
   is made.

Why not A as the gate: a peer conflict with the repo's Vitest, and an alpha
Miniflare dependency, make the main gate flaky for a reason unrelated to the
API. Why not B: a native build for a test double buys nothing over C. The
cost of C is that SQLite version drift between Node and D1 can hide a
syntax difference, which check 2 exists to catch. **If the parity job finds a
divergence the stand-in cannot model, escalate: promote A to gating.** This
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
| 07-0b | 07-0a | `packages/testing/src/cases/` (plain-function case set), `tools/d1-parity/`, root script `test:parity` (about 300 lines) | The same cases run under Vitest 5 on the stand-in and under the parity package; red: a deliberately loosened stand-in rule is caught by a case; passing `pnpm test:parity` output recorded; parity is a manual required-evidence gate, not run in CI (a workflow needs owner approval) | Peer conflict or alpha miniflare in the parity package; the two runners drifting | HARD |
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

## Workflow and governance

The phase page names `.github/workflows/api-tests.yml`
([phase-07.md:160](../../../planning/src/phases/phase-07.md#L160)). Any new or edited workflow needs a recorded
owner approval. The plan avoids a new workflow: the units run under the existing
`pnpm test` and `pnpm lint` in the Fast gate, and the parity run is manual
required evidence, never scheduled. Merging migrations, isolation or write-path
changes needs a recorded passing `pnpm test:parity`; reviewers check the
quoted output. A scheduled parity or restore-drill workflow is deferred for
owner approval.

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
  `dailyUtcCron(TIDE_INGEST_LOCAL, 2026, 2030)` equals it. The owner confirms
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

Owner items (also in human-todo): the local run time; the cron trigger entry
and any deploy; the fixture adapter must not run in production as-is;
`"superseded"` is not a `tide_fetch_status` value, so it lives only in the job
result and log; "retries at most three times" is read as 4 attempts; and the
status row is per source, not per station (one station's success hides another's
failure under the same source).
