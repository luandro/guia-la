# Spec: Phase 07 API slice, tenant-scoped Worker, D1 and honest data

- **Intent:** [intent.md](intent.md)
- **Scope:** PR units 07-0a/b (harness, added here), 07-1a/b to 07-6b, 07-9, 07-10
  and 07-12, plus `packages/contracts` and `packages/api-client`. Each
  requirement is observable by a test or a command. Proposed paths may change
  with the implementation ([phase-07.md:73-84](../../../planning/src/phases/phase-07.md#L73),
  [phase-07.md:150-161](../../../planning/src/phases/phase-07.md#L150)). 07-7, 07-8, 07-11 and every deploy are
  out of scope.

## Requirements

1. **Schema (07-1).** `packages/db` holds a Drizzle schema for
   `destinations` (slug, default locale, IANA timezone, flag set), `places`
   and categories, `media` (license, attribution, rights note),
   `boat_schedules`, `tide_observations`, `local_services`, `guides`,
   `trails`, `content_audit` and `migrations_log`
   ([phase-07.md:73](../../../planning/src/phases/phase-07.md#L73)). PR 07-1a adds `editor_roles`
   (email, `destination_id`, role) because Access authenticates but does not
   carry destination scope (see intent.md, Open questions); no later unit adds
   a table. Tenant-owned relationships use composite keys:
   `UNIQUE(destination_id, id)` on each parent, `UNIQUE(destination_id, slug)`
   on places and other slugged rows, and foreign keys on
   `(destination_id, place_id)` for `media` and `local_services`, so a row
   cannot reference a parent of another destination even if code is wrong. Every content
   table has a non-null `destination_id` with an index that leads with it.
   Text-bearing tables store per-locale values and a `machine_translated`
   flag per value (D-14,
   [decisions.md:112-123](../../../planning/decisions.md#L112)). Places and
   media carry `source`, `source_url`, `checked_at`, `license` and a
   `status` of `draft` or `published`; provenance fields are required, so
   a row without them is rejected by the database. The schema reuses the
   fixture vocabulary: weekday masks, validity windows and local wall times
   ([schedule.ts:22-112](../../../packages/core/src/schedule.ts#L22)). Times
   are stored as UTC instants; a schedule's local times stay as wall-clock
   text plus the destination zone. Generated migration SQL contains no
   `CREATE VIRTUAL TABLE`. Drizzle and Drizzle Kit are pinned to one exact
   version each, no range.

2. **Repository (07-2).** `packages/db` exports one entry,
   `forDestination(db, destinationId)`, and no unscoped query. A branded
   `DestinationId` cannot be built outside `packages/db` except by
   `resolveDestination(db, slug)`, which reads the destination row. (The
   unrelated string-union `DestinationId` in
   [loader.ts:44](../../../packages/fixtures/src/loader.ts#L44) is a fixture
   key; the plan renames one of them to avoid confusion.) Every list, get,
   insert, update and delete adds `destination_id` itself. A get by id for a
   row of another destination returns not found, the same result as a missing
   row, so id enumeration reveals nothing. An ESLint rule
   (`db-boundary/no-raw-db`, in
   [tools/eslint-rules](../../../tools/eslint-rules)) rejects imports of
   `drizzle-orm` and `drizzle-orm/d1`, any `D1Database` type reference, and
   `env.DB` access outside `packages/db`, and `pnpm lint:db-boundary`
   runs it alone. A planted violation fails the rule with file and line
   ([phase-07.md:74](../../../planning/src/phases/phase-07.md#L74), [review.md:38](../../../planning/review.md#L38)).

   The Worker entry calls `createRepositoryContext(env)` from
   `packages/db`, the only code that reads `env.DB`; `apps/api` receives the
   context, never the binding. The lint rule also covers package subpaths,
   re-exports, dynamic imports and indirect access such as
   `const { DB } = env`, `env["DB"]` and passing `env` to a helper. The one
   lookup that is not destination-scoped is `resolveEditorRole(db, email)`:
   it returns roles only, is documented as the single audited exception, and
   has its own test.

3. **Skeleton (07-3).** `apps/api` is a Hono app mounted under `/v1`. Every
   response, success or error, uses one envelope: `{ data, meta }` on
   success and `{ error: { code, message, requestId } }` on failure. `meta`
   carries `destination`, `locale`, `fallback`, `generated_at`,
   `source` and `cache` ([phase-07.md:112-129](../../../planning/src/phases/phase-07.md#L112)). An unhandled
   exception returns a 500 envelope with a request id and no stack trace or
   SQL text. Each route class sets `Cache-Control`: public read routes get a
   short public max-age; authenticated and write routes get `private,
   no-store` and never carry a public cache header (legacy #65,
   [decisions.md:97-99](../../../planning/decisions.md#L97)). A request id is
   generated or accepted from a bounded header, and echoed.
   **Envelope text and i18n.** In an error envelope, `code` and `reason` are
   the stable contract. `message` is English developer text, excluded from
   the user-facing i18n rule; clients localize by code. Every code in the
   `packages/contracts` error-code list has a catalog key in all six locales
   in the key file the app consumes, and a test fails when a code lacks a key
   in any locale (D-14).
   **Freshness-aware caching.** Public max-age never exceeds the time left in
   the response's validity window, so a tide or boat answer is not cached
   past `valid_until`; a `data_available: false` response gets a short TTL so
   recovery shows quickly; locale is part of the cache key (canonical
   `?locale=`, `Vary: Accept-Language` when the header decides), and no
   cookie is read or set. Public routes are cacheable at the edge on the
   normalized URL, which bounds origin reads at $0.
   `GET /v1/meta/build` returns commit, build time and migration hash
   read from injected bindings, and returns `"unknown"` explicitly, never a
   guessed value, when they are absent.

4. **Public reads (07-4).** No authentication anywhere on these routes, and no
   visitor-account surface (D-13a approved, D-13b approved).
   - `GET /v1/destinations/:slug`: name, default locale, supported locales,
     timezone.
   - `GET /v1/destinations/:slug/places` and `.../places/:placeSlug`:
     published places only. A draft is not found, not forbidden. Each place
     returns provenance (`source`, `checked_at`, `license`).
   - **Locale.** The request locale comes from `?locale=` or
     `Accept-Language` among the six locales. `resolveContent` semantics
     ([content.ts:1-40](../../../packages/core/src/content.ts#L1)) apply
     per field: a missing translation serves the default locale with
     `fallback: true` and the locale actually served, and machine-translated
     text carries `machineTranslated: true` until an editor clears it. An
     unsupported locale is a 400 envelope, never a silent default (D-14).
   - `GET /v1/destinations/:slug/boats/next`: next departures computed on
     the server in the destination's IANA zone (`America/Belem` for
     Cotijuba), honoring the weekday mask, `validFrom`/`validUntil`
     (inclusive local dates) and schedule exceptions. The route takes no
     instant from the request (an `at` query key is a 400, like any unknown
     key); time comes only from the injected clock, tests pass it to
     `createApp({ now })`, and freshness is measured at response time. At
     21:30 local on 31 December the local day is 31 December even when UTC is
     already 1 January, and a departure after midnight local belongs to the
     next local day
     ([phase-07.md:133](../../../planning/src/phases/phase-07.md#L133)). A destination with no water journey
     (Serra) returns an empty list with `data_available: true`, not an error.
   - `GET /v1/destinations/:slug/tides`: points with the series validity
     window. When no series covers the requested local day, or the last
     fetch failed, the response is HTTP 200 with
     `data_available: false`, a `reason` code (`no_series`,
     `stale`, `provider_failed`) and `last_good_fetch_at` when one exists.
     It never contains points from another day, an older series relabeled
     fresh, or placeholder values (legacy #62).
   - Every data route has a zod response schema in `packages/contracts` and
     an OpenAPI operation. A response that fails its schema fails the
     contract test.

   Fallback is per field, not per place: each localized field reports the
   locale actually served and its own `fallback` and `machineTranslated`
   flags, and a cached response never serves one locale's text under
   another's key. Two destinations may use the same slug; every lookup is by
   destination first. The translation-review queue is not built here: only
   the API that clears `machineTranslated` per field exists (07-6b), and the
   queue UI is 07-8. Protected draft reads exist only under `/v1/admin`,
   require a role for that destination, and are never reachable publicly.

5. **Contracts and client.** `packages/contracts` exports the zod schemas
   (reusing `@guia-la/core` types where they exist) and a committed OpenAPI
   JSON generated from them; a test fails when the committed file differs from
   a fresh generation. `packages/api-client` is generated from that
   document and typed; a type test fails if a route is missing or its response
   type drifts. Neither package imports `packages/db` or Cloudflare types.

6. **Editor auth (07-5).** Protected routes sit under `/v1/admin`. A
   middleware reads the `Cf-Access-Jwt-Assertion` header, verifies signature,
   issuer, audience tag and expiry against a keyset, and extracts the email
   ([Cloudflare docs](https://developers.cloudflare.com/cloudflare-one/identity/authorization-cookie/validating-json/)).
   The keyset, issuer and audience come from bindings, and the verifier takes
   an injectable key source so tests use a locally generated key pair and no
   network. Results: no header, bad signature, wrong audience, wrong issuer,
   expired or not-yet-valid token all give 401 with the envelope and no
   detail on which check failed. A verified email with no `editor_roles`
   row gives 403. A role for destination A on a route of destination B gives
   403, and the denial is written to the log as a structured entry (request
   id, email hash, route, destination), never the raw token. Roles are
   `editor` and `admin`; only `admin` may change publish state of another
   editor's place in this feature (editor may publish their own). Missing
   Access configuration fails closed: the middleware denies, it never skips
   ([decisions.md:87-91](../../../planning/decisions.md#L87)). The
   destination for a protected route comes from the path, then is checked
   against the role row; a client-sent destination header is never trusted.

   **Token hardening.** The verifier accepts only `alg: RS256`; `none` and
   any `HS*` algorithm are rejected. The token header `kid` must match a key
   in the keyset, otherwise 401. Clock tolerance is 60 seconds. The verified
   principal (email and roles) is set into the request context by the
   middleware only; handlers cannot read the raw header or change the
   principal.

7. **Editor writes (07-6).** Under `/v1/admin/destinations/:slug`:
   create, update, publish and unpublish a place, and register media. A new
   place is `draft`. Publish is refused (422) unless `source`,
   `checked_at` and `license` are present and the default-locale entry
   exists. Media registration without license and attribution is 422. Editing
   a translated field sets that locale's `machine_translated` to false only
   when the request says the editor reviewed it; editing the default locale
   leaves other locales flagged until reviewed. Every write runs in one
   `batch` with its `content_audit` row (editor email, route, before and
   after summary, source), so a write without an audit row cannot commit and
   an audit row without its write cannot exist. Contact fields on
   `local_services` publish only when `contact_consent` and
   `publish_contact` are both true
   ([APPROVAL-LIST.md:38-41](../../security/APPROVAL-LIST.md#L38)). Unknown
   fields in a body are rejected, not ignored.

   **Mutation integrity.** A place's `destination_id` never changes after
   insert, and a body that carries it is rejected. Update and publish carry
   the row `version`; the `UPDATE` includes `WHERE destination_id = ? AND
   id = ? AND version = ?`, so role, ownership and version are part of the
   mutation itself, not a prior read. A stale version gives 409; a zero-row
   result gives 404; neither writes an audit row. The audit insert runs in
   the same `batch` and is conditional on the mutation having changed a row
   (for example `INSERT ... SELECT ... WHERE changes() > 0`; the stand-in and
   the workerd parity run both prove it). Atomicity uses `batch` only; D1 has
   no interactive transaction, and the stand-in rejects one. Media registered
   in destination A against a place id of destination B is refused. Audit
   rows hold the editor identity as an email hash plus a role, and a stated
   retention period (proposed 24 months, inferred; the owner confirms, with
   the telemetry approval that approval-list item 13 requires).

8. **Ingestion (07-9).** `TideProvider` is an interface
   (`fetch(station, window) -> Result`) in the API package, with a
   `FixtureTideProvider` that reads the validated fixture and labels rows
   `source: "fixture"`. A scheduled handler calls the provider and writes
   observations with `source`, `fetched_at`, validity window and a fetch
   status row. On provider failure or invalid data it writes a failure
   status and leaves earlier series untouched. It never inserts a
   substitute, interpolated or copied series. Tests drive the handler with an
   injected clock; the cron is expressed as a UTC expression with a test
   proving the intended local time ([phase-07.md:81,133](../../../planning/src/phases/phase-07.md#L81)). Weather
   is out of scope; only the tide interface exists. No provider key, URL or
   secret appears in code or config.

   **Ordering and retries.** A fetch result never overwrites a series with a
   later `fetched_at` or later validity start; writes are idempotent per
   (destination, station, series start). Each cron run retries a failed fetch
   at most three times with a bounded delay from the injected clock, writes a
   failure status per attempt, and ends. A late older result is recorded as
   superseded and ignored.

9. **Backup and drill (07-10).** `scripts/export-d1.mjs` writes a full SQL
   dump of the local database (the `d1 export` stand-in, since no remote
   exists), and `scripts/restore-drill.mjs --target scratch` restores a dump
   into a fresh scratch database, then compares per-table row counts and a
   per-table checksum, exiting non-zero and naming the table on any
   mismatch. A CI guard (`pnpm check:migrations`, lands in 07-1a before the first migration, and runs in `pnpm test`
   ([phase-07.md:82](../../../planning/src/phases/phase-07.md#L82),
   [review.md:46](../../../planning/review.md#L46)). The remote R2 Workflow, the
   Time Travel path and the quarterly human drill are not built here.

    The drill also reopens the scratch database, runs `PRAGMA
    foreign_key_check` and `integrity_check`, and reads restored data for
    both destinations through the repository, expecting zero cross rows.

10. **Tenant A/B suite and cost (07-12).** One parameterized suite enumerates
    every route in the app's route table and fails when a route is not
    covered, so a new route cannot ship untested. For every protected route:
    anonymous gives 401, a Serra editor on a Cotijuba resource gives 403 by id
    and by slug, and a Cotijuba editor sees only Cotijuba rows on lists. For
    every public route, a published Serra row never appears in a Cotijuba
    response, and the reverse. Removing the destination filter from one
    repository query must make the suite fail naming the route
    ([phase-07.md:201](../../../planning/src/phases/phase-07.md#L201)); 07-12
    keeps that deliberate-failure demonstration (`tools/tenant-leak-demo`:
    it patches one query, runs the suite, restores the file and checks the
    tree is clean, with no production hook). Cost instrumentation counts
    requests per route per day and sums `meta.rows_read` and
    `meta.rows_written` from the D1 result metadata inside the repository
    ([D1 metrics](https://developers.cloudflare.com/d1/observability/metrics-analytics/));
    there is no statement log, and the stand-in fills the same fields.
    `GET /v1/admin/destinations/:slug/cost` returns only the caller's own
    destination to an admin of that destination, because roles are per
    destination; a platform-wide view would need a separate platform role,
    which is not built here. The counts live in a bounded in-memory ledger per
    isolate (`packages/db/src/cost.ts`), so the answer says
    `scope: "isolate"` with `collecting_since`, which is that destination's own
    first recorded instant on the collection clock and is never derived from
    another's traffic; a row's day is the bucket's day (a cron event's
    scheduled time), so a delayed run can report a row for a day earlier than
    `collecting_since`, and retention runs on the collection clock, never the
    bucket. A durable store is an owner item and no table was added for it. A request
    whose final answer is a refusal (401 or 403) or an unmatched path counts
    nothing, even when scoped reads ran to produce the refusal; the cost route
    itself is not counted (a HEAD of it is the GET route's work), and the slug
    and role lookups that run before a scoped handle are an undercount of at
    most two queries per request. Quotas are
    not shown: D1 quotas are account-wide, so a per-destination number would
    mislead. R2 operation counts are out of scope until 07-7 exists.
    The route enumerator and the suite skeleton land in 07-3, and every route
    PR adds its own rows, so the suite gates from the first data route. The
    suite also checks same-slug collisions, foreign ids presented under the
    caller's authorized destination, and that a denied write leaves both
    destinations' rows and the audit table unchanged.

11. **Offline and no network.** No test or script in this feature opens a
    network socket to Cloudflare or any third party, reads a `.dev.vars` or
    `.env` file, or needs an account. `pnpm test` passes on a clean clone
    with no secret set. Missing secrets fail closed
    ([credentials.md:48-52](../../pipeline/credentials.md#L48)).

## Non-requirements

- No media upload or presign, no console UI, no rebuild hook, no deploy, no
  `wrangler.toml`, no Access application, no real tide or weather provider.
- No visitor accounts, no anonymous write, no cookies.
- No full-text search; `LIKE` only until a measured need, because virtual
  tables break export ([phase-07.md:141](../../../planning/src/phases/phase-07.md#L141)).
- No legacy data import ([phase-07.md:146](../../../planning/src/phases/phase-07.md#L146)).

## Security and privacy

- Authorization is server-side on every protected route. Role plus
  destination is checked per request; there is no session to forge.
- Logs contain a hash of the editor email, not the email, and never a token,
  secret or visitor data ([APPROVAL-LIST.md:36](../../security/APPROVAL-LIST.md#L36)).
- Error envelopes do not distinguish "exists in another destination" from
  "does not exist".
- Fixtures stay synthetic; Serra and Cotijuba rows carry `source: "synthetic"`
  or `"fixture"`.

## Evidence for the acceptance gate

Each requirement above maps to a named test in plan.md. The PR evidence quotes
the red run and the green run for each unit, the tenant A/B report, the drill
output with matching counts, and the unavailability tests
([phase-07.md:196-206](../../../planning/src/phases/phase-07.md#L196)). Items that need staging (live denial
screenshots, CPU p95, the R2 backup object) stay unchecked and are listed as
human-gated in plan.md.
