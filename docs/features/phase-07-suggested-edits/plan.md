# Plan: suggested edits for published places

Each unit is its own hard PR, with its failing tests committed first (D-15). No
unit merges before D-28 is approved (the owner decided items 3 and 13 on
2026-12-17, [intent.md](intent.md)). D-28 and ADR-0030 remain proposed; D-27 and
other decision statuses do not change.

## SE-1 — Published-place PATCH authorization, live roles, and zero-row fallback

**Files:** `packages/db/src/place-writes.ts`, `packages/db/src/place-audit.ts`,
`apps/api/src/routes/v1/admin/places.ts`; update existing D-27 fixtures/tests in
`apps/api/test/admin/published-place-patch.test.ts`,
`packages/db/src/place-writes.test.ts`, and
`packages/db/src/parity-cases.test-helper.ts`. Update the existing D-27
expectations that let a non-owner editor PATCH a published place to the D-28
403 outcome.

**Red-first tests:**

1. Non-owner, non-admin editor PATCH on a published place → **403 `forbidden`**,
   0 rows written, no audit row, structured `auth_forbidden` log emitted.
2. Non-owner, non-admin editor PATCH on a published place with a **stale
   version**, a **valid body naming a review locale neither stored nor
   supplied**, an **unpublishable** change, or an **identical no-op** patch →
   **403 `forbidden`** in every case (authorization runs before version,
   reviewed-locale, eligibility, and no-op). A **malformed `reviewed`/
   `reviewed_fields` shape** is **400 `bad_request`** even for a non-owner editor
   (request-schema validation runs first).
3. Published place with `created_by IS NULL`: editor → **403**, admin → **200** with
   an audit row.
4. Admin who is not the creator PATCH on a published place → **200**, version
   bumped, audit row written (`actor_role: 'admin'`).
5. **Revoked creator or admin** (role deleted from `editor_roles` between
   `requireRole` and `UPDATE`) PATCH on a published place (both real change and
   no-op) → **403**, 0 rows, no audit row.
6. **Revoked editor** (role deleted between `requireRole` and `UPDATE`) PATCH on a
   **draft** place (both real change and no-op) → **403**, 0 rows, no audit row.
7. **Admin demoted to `editor`** between read and `UPDATE` on another's published
   place (both real change and no-op) → **403**, 0 rows, no audit row.
8. **Admin who is the creator demoted to `editor`** between preflight and `UPDATE`
   on their own published place → **200**, audit row records live
   `actor_role = 'editor'`. Conversely, an editor promoted to admin before
   preflight can PATCH another's published place (200, live
   `actor_role = 'admin'`); a promotion after a preflight 403 does not change
   that response.
9. **Draft published between reads and `UPDATE`**: a non-owner editor gets
   **403** in both windows, between the route preflight and the repository's
   second read (`packages/db/src/place-writes.ts:507-516`) and between that
   read and the `UPDATE`; owner/admin gets **409** in both because the version
   moved. Neither writes a row or audit row.
10. **Zero-row fallback completeness:**
    - Authorized **no-op** PATCH on a published place and on a draft place → **200**,
      version unchanged, **0** audit rows.
    - Row deleted between pre-read and `UPDATE` → **404**, no audit row.
    - Live destination `default_locale` change making a published result ineligible
      → **422**, no audit row.
    - Unpresentable stored row on zero-row no-op → **404** (never 500).
11. **Workerd parity:** run the SE-1 ownership, revocation, demotion/promotion,
    draft→published race, and no-op cases on `pnpm test:parity`.
12. **Must stay green:** creator PATCH on published place (200); non-owner live
    editor PATCH on draft place (200); existing 422 ineligible published PATCH;
    existing 409 stale/slug collision and 422 unknown category; wrong-destination
    place id → 404; no-role/wrong-URL-destination → 403.
13. **Live-role SQL recheck scope:** the live `editor_roles` predicate guards
    every place PATCH, draft and published (a revoked editor's draft PATCH is 403
    with 0 rows even with no published transition), and every suggestion write
    (create, accept, reject, withdraw). Publish and unpublish keep today's
    request-time role check and are out of scope; their behavior does not change.

## SE-2 — Migration and repository for `place_suggestions`

**Files:** new migration, Drizzle schema, `packages/db/src/place-suggestions.ts`,
`repository.ts`, and workerd parity cases.

**Schema and constraint tests:**

1. Composite FK `(destination_id, place_id)` rejects a place from another
   destination; `place_id NOT NULL` is enforced.
2. Status CHECK rejects unknown statuses; reason CHECK rejects unknown reasons and
   any non-null reason when `status != 'rejected'`; decision-column CHECK rejects
   decision values on `pending`, missing decision values on decided rows, or
   `decided_by_role_id != author_role_id` on `withdrawn`; JSON CHECK rejects empty
   `{}` or non-object `patch`/`base`.
3. `EXPLAIN QUERY PLAN` verifies destination-leading indexes on pending-count,
   list, and retention-cutoff queries.

**Creation (`POST`) repository tests:**

4. Diff extraction across `slug`, `category_id`, `lat`, `lng`, `source`,
   `source_url`, `checked_at` by epoch milliseconds, `license`, and per-field
   `content[locale].name`/`summary`: store only differing fields; omit unchanged
   sibling fields; record an absent locale as absent (`null`) in `base`; reject a
   no-op (including ISO-format-equivalent `checked_at` and `-0` versus `0`) with
   400.
5. Per-field flags: fixing `fr.name` (`false`) on an MT locale with
   `machineTranslatedFields: { name: false, summary: true }` stores only `fr.name`
   and succeeds; clearing unchanged `fr.summary`'s flag gives 400 and stores
   nothing; sending `reviewed` or `reviewed_fields` gives 400; a
   machine-translated default-locale entry gives 400 for any live role, before
   the creator/admin 409 `direct_edit_allowed`.
6. POST validation: foreign/unknown `category_id` → 422; future `checked_at` →
   422; `source_url` failing the SQLite CHECK → 400; an already-taken suggested
   `slug` → 409 `conflict`.
7. Atomic `INSERT` preconditions and races:
   - Parallel inserts by the same editor stop strictly at **20** pending
     suggestions; the 21st gets `suggestion_limit_reached` (409). Stale pending
     suggestions still count toward 20; decided/withdrawn/deleted ones do not.
   - PATCH (version bump) or unpublish between version check and `INSERT` stores
     nothing and returns `conflict` / `place_not_published` (409).
   - **Revoked editor** between read and `INSERT` stores nothing and returns **403**.
   - **Editor promoted to `admin`** between preflight and `INSERT` stores nothing
     and returns **409 `direct_edit_allowed`**.
   - **Admin demoted to `editor` before preflight**: the request continues to the
     `INSERT`, and the live editor creates a valid suggestion (201) unless they
     are the creator. A demotion after a preflight **409 `direct_edit_allowed`**
     does not reopen the request: that 409 is final.
   - **Creator** or **admin** at preflight attempting POST returns **409
     `direct_edit_allowed`**, final for the request.
   - Missing, foreign-destination, or unpresentable place returns **404**.
   - **Advisory-then-stale:** a 201 POST whose category is then deleted, whose
     `slug` is then taken by another place, or whose destination default locale
     then changes. Accept rechecks each against live data: the suggestion stays
     `pending`, and Accept returns **422** (category, default locale) or **409
     `conflict`** (slug).
   - **Zero-row `INSERT` with no visible failure** (a predicate flipped back:
     temporary demotion reversed) → **409 `conflict`** (retryable), nothing
     stored, never 201.
   - Creation writes **0** `content_audit` rows.

**Accept repository tests:**

8. Atomic five-statement batch: updates `places` (`version + 1`, `write_token`),
   writes one `content_audit` row (`entity_type='place'`, `action='update'`, live
   `actor_role`, no content text or emails), and marks the suggestion `accepted`
   (`decided_by_role_id`, `decided_at`). Silencing/erasing the audit row or
   silencing the suggestion status update triggers the guard and rolls back all
   statements. A zero-row place update writes no audit row and no suggestion
   decision, and the request gets the normal 403/404/409/422 classification.
9. Concurrency races:
   - Two parallel accepts on the same suggestion → exactly one wins (200), the
     other gets **409 `suggestion_already_decided`**, place version bumps once, one
     audit row.
   - Accept vs Reject and Accept vs Withdraw, in both orders → a decided
     suggestion never modifies `places` or writes an audit row; loser gets **409**.
   - PATCH or unpublish between accept's read and batch → **409**, suggestion stays
     `pending`, 0 audit rows.
   - Suggestion deleted by retention between accept's read and batch → **404**,
     place unchanged, 0 audit rows.
   - After Accept bumps the place version, a subsequent PATCH or Accept holding
     the old version gets **409**.
   - Zero-row place update whose fallback re-read finds every condition now
     satisfied (a predicate flipped back: default locale restored, a temporary
     demotion reversed) → **409 `conflict`** (retryable), place and suggestion
     unchanged, 0 audit rows; never 200 without a write.
10. Field-level conflict and merge rules, covering all field types:
    - **Non-content typed fields:** changing `lat`, `lng`, `category_id`, `slug`,
      `source`, `source_url`, `checked_at`, or `license` via direct PATCH before
      Accept causes **409 `field_conflict`**, even when Accept sends the new place
      version; suggestion stays `pending`, no audit row.
    - **Content text conflict:** changing the same `(locale, field)` text before
      Accept → **409 `field_conflict`**.
    - **Content flag-only review:** clearing the machine-translated flag of a
      suggested `(locale, field)` without changing its text does not block Accept
      (200); Accept replaces the text and applies the suggested flag.
    - **Non-conflicting concurrent edits:** changing a different top-level field,
      a different locale, or the sibling field (for example `summary` when the
      suggestion changes only `name`) succeeds (200), preserves newer sibling text
      and flag, and normalizes `machineTranslated` /
      `machineTranslatedFields`.
    - **Absent locale conflict:** adding `fr` after a suggestion recorded it as
      absent causes **409 `field_conflict`**, even if the new locale has identical
      text; Accept succeeds (200) if `fr` is still absent.
11. Live constraints on Accept:
    - Live destination `default_locale` change making the merged result
      unpublishable → **422**, suggestion stays `pending`, 0 audit rows.
    - Suggested `slug` colliding with another place created after POST → **409**,
      suggestion stays `pending`, 0 audit rows.
    - Suggested `category_id` deleted/missing at Accept → **422**, suggestion
      stays `pending`, 0 audit rows.
    - Place currently `draft` → **409 `place_not_published`**, suggestion stays
      `pending`; after re-publishing, Accept succeeds (200).
    - Invalid `source_url` constraint at Accept → **400**, suggestion stays
      `pending`, 0 audit rows.
12. Live authorization races on Accept:
    - **Revoked creator** or **revoked admin** between read and batch → **403
      `forbidden`**, place unchanged, suggestion stays `pending`, 0 audit rows.
    - **Admin demoted to `editor`**, neither creator nor author → **404
      `not_found`** (isolation), nothing written.
    - **Admin demoted to `editor`**, not creator but is author → **403
      `forbidden`**, nothing written.
    - **Admin demoted to `editor`** and is creator → **200**, audit row records
      live `actor_role = 'editor'`.
    - **Editor promoted to `admin`** before preflight → **200** when the
      suggestion is otherwise valid and pending; a promotion after a preflight
      denial does not change that 403/404 response.

**Reject and withdraw repository tests:**

13. Reject by creator or admin on a pending suggestion, with its place both
    `published` and `draft`, with and without a valid reason → **200**,
    `decided_by_role_id`/`decided_at` set, 0 `places` rows, 0 audit rows.
14. Withdraw by author (`editor`, or author later promoted to `admin`) on a
    pending suggestion with its place both `published` and `draft` → **200**,
    `decided_by_role_id = author_role_id`, 0 audit rows.
15. Reject/withdraw zero-row classifications:
    - **Revoked creator/admin** on Reject, **revoked author** on Withdraw → **403
      `forbidden`** (never 200, never 404).
    - Demoted admin who is neither creator nor author → **404** on Reject or
      Withdraw; demoted admin who is not creator but is author → **403** on Reject;
      demoted admin who is creator but not author → **403** on Withdraw.
    - Demoted admin who is creator can still Reject (**200**); an editor promoted
      to admin before preflight can Reject a pending suggestion (**200**), as can
      an author promoted to admin before preflight, and a promotion after a
      preflight denial does not change that 403/404 response.
    - Readable but not decidable: author calling Reject who is neither the place
      creator nor a live admin → **403**; creator/admin who is not author calling
      Withdraw → **403**.
    - Unreadable (other editor or foreign destination id) → **404**.
    - Already decided (`accepted`, `rejected`, or `withdrawn`, including repeat
      call) → **409 `suggestion_already_decided`**.
    - Reject zero-row fallback whose re-read finds a live authorized creator/admin
      and the suggestion still `pending` (a predicate flipped back) → **409
      `conflict`** (retryable), suggestion stays `pending`, never 200.
    - Withdraw zero-row fallback whose re-read finds a live authorized author and
      the suggestion still `pending` (a predicate flipped back) → **409
      `conflict`** (retryable), suggestion stays `pending`, never 200.
    - Deleted suggestion → **404**.
16. Visibility and keyset pagination: list filters by role (admin sees all,
    creator sees own-place and own-authored suggestions, other editor sees only
    own-authored suggestions), supports optional `status`, and pages without
    duplicates or skips.
17. **Workerd parity (`pnpm test:parity`):** run batch atomicity, guard rollback,
    conflict, limit-of-20 race, live-role revocation/demotion/promotion, and
    cross-destination isolation cases on workerd.

## SE-3 — Contracts, OpenAPI, API client, error catalogs, and HTTP routes

**Files:** `packages/contracts/src/*`, `packages/api-client/*`,
`apps/api/src/i18n/error-codes.*.json`,
`apps/api/src/routes/v1/admin/suggestions.ts`, `apps/api/src/route-table.ts`,
`apps/api/test/tenancy/*`, and `packages/contracts/src/operations.ts`.

1. **Full permission matrix per role** (creator, admin, other editor, no role,
   wrong URL destination, unauthenticated 401) across all six routes. Verify exact
   HTTP status, error `code`, `Cache-Control: private, no-store`, and envelope
   schema compliance.
2. All five new `ERROR_CODES` (`direct_edit_allowed`, `place_not_published`,
   `suggestion_limit_reached`, `suggestion_already_decided`, `field_conflict`) are
   present in all six `apps/api/src/i18n/error-codes.{en,pt-BR,es,fr,nl,de}.json`
   files; `error-codes.test.ts` stays green.
3. **Wire validation:**
   - Name fix clearing unchanged summary's flag → **400**; valid
     `machineTranslatedFields` fix → **201**.
   - `reviewed`, `reviewed_fields`, unknown keys, and empty diff → **400**.
   - Invalid reject `reason` or free text → **400**; valid enum reason and `{}` →
     **200**.
   - Non-empty body on Withdraw → **400**; `{}` → **200**.
   - Malformed UUID `:id` / `:placeId` or malformed `?cursor=` / `?status=` →
     **400**.
   - `Sec-Fetch-Site: cross-site` → **403** and non-JSON `Content-Type` → **400**
     on all four POST routes (`jsonWrite`).
   - Unpresentable stored place (`presentPlace === null`) → **404** on suggestion
     POST, GET detail, and Accept (never 500).
4. **Isolation and A/B tenant suite:**
   - A foreign destination's `placeId` or `suggestionId` under the caller's
     authorized destination → **404** on every route.
   - A non-author, non-creator editor naming another editor's suggestion id →
     **404** on GET/Accept/Reject/Withdraw.
   - `OPERATIONS`, `ROUTE_TABLE`, OpenAPI JSON diff check, `api-client` type test,
     and parameterized tenant A/B suite cover every new route.
   - No public route exposes suggestions; 401/403 refusals count zero in the cost
     ledger; no email appears in any response, log, or audit row.
5. **End-to-end flows:** limit of 20 pending; `GET /suggestions/:id` returns both
   proposed (`patch`/`base`) and current place values; Accept returns 200 with the
   updated place at `version + 1` and updates the public place read.

## SE-4 — 24-month retention pruning (`place_suggestions` under D-28 and `content_audit` under D-17)

**Files:** `packages/db/src/*`, `apps/api/src/scheduled.ts`, and the migration
adding `content_audit(destination_id, occurred_at)`.

1. **Injected clock and exact boundary:**
   - A suggestion with `created_at` 24 calendar months plus 1 ms old (`< cutoff`)
     is deleted for all four statuses (`pending`, `accepted`, `rejected`,
     `withdrawn`) and for both `draft` and `published` places. The place remains;
     0 `content_audit` rows are written.
   - A suggestion with `created_at` equal to cutoff or one day younger stays.
   - Leap-day cutoff: e.g. `2028-02-29` minus 24 months → `2026-02-28`, and
     `2026-02-28` minus 24 months → `2024-02-28`.
   - A decided suggestion with `created_at < cutoff` but `decided_at >= cutoff` is
     deleted; retention is measured from `created_at`.
2. **D-17 `content_audit` pruning:** an audit row with `occurred_at < cutoff` is
   deleted; a row one day younger stays. The cutoff uses `occurred_at`, not
   `checked_at`.
3. **Tenancy and DB-boundary compliance:** pruning uses destination-scoped
   repository methods (passes `pnpm lint:db-boundary`), deletes only within each
   destination, and leaves destination B untouched when pruning destination A.
   Query count stays within D-23's free-tier 50-query invocation budget.
4. **Concurrency:** if pruning deletes a suggestion while Accept/Reject/Withdraw is
   in flight, that write returns **404**, with 0 rows changed and 0 audit rows.
5. **Scheduled dispatch:** `handleScheduled` invokes retention on its configured
   UTC cron expression and ignores unknown crons.

**Order:** SE-1 first, because it closes the gap alone. Until SE-3 lands, an editor
who is not the creator asks the creator or an admin to make the change.

**Riskiest step:** Accept, in SE-2. It must follow the audited batch in
`place-writes.ts`. The audit insert reads `changes()`, so it stays directly after
the place update. The suggestion update and its guard come after the audit guard.

**Rejected options:**

- PATCH that silently becomes a suggestion. The editor would not know whether the
  change is public.
- Blocking Accept on any version change. Two pending suggestions for one place
  would cancel each other.
- A second copy of the whole place for each suggestion. It hides what changed and
  overwrites newer edits.
