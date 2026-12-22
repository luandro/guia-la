# Spec: suggested edits for published places

- **Intent:** [intent.md](intent.md)
- **Decision:** [D-28](../../../planning/decisions.md), proposed. If approved, it
  replaces the published-place PATCH choice in D-27.
- **Status:** proposed with D-28. Not implementable until D-28 status is
  approved. The owner decided items 3
  and 13 on 2026-12-17
  ([#75 comment](https://github.com/luandro/guia-la/pull/75#issuecomment-7819063475));
  D-28 and ADR-0030 stay proposed until the owner sets D-28 to approved. Implementation
  will use the decision table as a test oracle (one table-driven test per row).

## Write decision table

Read each row with the authorization and precedence rules in Requirements 1–7.
“Rows” counts application rows, with audit rows shown separately. A failed write
stores or deletes no application row and writes no audit row. Every HTTP result
below is destination-scoped; each place PATCH (draft or published) and each
suggestion write (create, accept, reject, withdraw) authorizes from the current
`editor_roles` row at the mutation, not only the role snapshot made by
`requireRole` at request entry
(`apps/api/src/middleware/auth.ts:158-179`). Publish and unpublish keep today's
request-time role check and are out of scope for D-28. The auth middleware returns 401 for
an invalid Access identity and 403 when the destination role is absent
(`apps/api/src/middleware/auth.ts:110-189`); write-route fetch-site and content-
type guards return 403/400 (`apps/api/src/routes/v1/admin/shared.ts:27-39`).

| Operation and actor/state | HTTP / internal result | Rows | Audit |
| --- | --- | --- | --- |
| Any protected request, missing/invalid/expired Access JWT | 401 `unauthorized` | 0 | no |
| Any protected route, no live role for URL destination or wrong URL destination | 403 `forbidden` | 0 | no |
| Any write, `Sec-Fetch-Site: cross-site` | 403 `forbidden` | 0 | no |
| Any write, non-JSON body, malformed JSON, or invalid request schema (wrong types, unknown fields, malformed `reviewed`/`reviewed_fields` shape) | 400 `bad_request` | 0 | no |
| Any D-28 write (place PATCH or suggestion write), role revoked after `requireRole` but before mutation | 403 `forbidden` | 0 | no |
| Valid request, scoped place/suggestion id is missing/foreign/unreadable, or its stored place cannot be presented, while actor still has a live destination role | 404 `not_found` | 0 | no |
| PATCH draft: any live destination editor/admin, current version, valid changed fields | 200 | 1 `places` (`version + 1`, `write_token`) | yes, 1 `content_audit` |
| PATCH draft: any live destination editor/admin, current version, identical publishable values | 200 no-op | 0; version unchanged | no |
| PATCH draft: stale version; or authorized owner/admin races with draft→published | 409 `conflict` | 0 | no |
| PATCH published: live creator or admin, current version, valid changed fields | 200 | 1 `places` (`version + 1`, `write_token`) | yes, 1 `content_audit` |
| PATCH published: live creator or admin, current version, identical publishable values | 200 no-op | 0; version unchanged | no |
| PATCH published: live editor who is neither creator nor admin, including `created_by IS NULL` | 403 `forbidden` (even if stale, a valid body names an unstored/unsupplied review locale, unpublishable, or no-op) | 0 | no |
| PATCH draft→published race: live non-creator editor | 403 `forbidden` | 0 | no |
| PATCH, either state: authorized actor with stale version; or published place becomes draft before write | 409 `conflict` | 0 | no |
| PATCH, either state, authorized actor: review locale not stored or supplied, or `source_url` CHECK | 400 `bad_request` | 0 | no |
| PATCH, either state: `slug` collision | 409 `conflict` | 0 | no |
| PATCH, either state: unknown/foreign category or published result not eligible against live data | 422 `unprocessable` | 0 | no |
| Suggestion POST: live non-creator `editor`, published place, matching version, non-empty diff, valid constraints, fewer than 20 pending | 201 | 1 `place_suggestions` (`pending`) | no |
| Suggestion POST: live creator or admin, valid request schema, regardless of draft/version/diff/limit | 409 `direct_edit_allowed` | 0 | no |
| Suggestion POST: live non-creator editor, draft place | 409 `place_not_published` | 0 | no |
| Suggestion POST: live non-creator editor, stale version | 409 `conflict` | 0 | no |
| Suggestion POST: live non-creator editor, zero-row insert whose re-read shows no listed failure (a predicate flipped back) | 409 `conflict` (retryable) | 0 | no |
| Suggestion POST: live non-creator editor, 20 pending suggestions | 409 `suggestion_limit_reached` | 0 | no |
| Suggestion POST: any live role, machine-translated flag on the default-locale entry, `reviewed`, `reviewed_fields`, unknown field, wrong type, or malformed body (schema first); or live non-creator editor, no-op or bad per-field flag | 400 `bad_request` | 0 | no |
| Suggestion POST: live non-creator editor, category missing/foreign or result unpublishable/future `checked_at` | 422 `unprocessable` | 0 | no |
| Suggestion POST: live non-creator editor, invalid `source_url` | 400 `bad_request` | 0 | no |
| Suggestion POST: live non-creator editor, `slug` already taken | 409 `conflict` | 0 | no |
| Accept: live creator or admin, pending suggestion, published/current/publishable place, matching version and bases | 200 | 1 `places` + 1 `place_suggestions` | yes, 1 `content_audit` |
| Accept: live editor who is not creator/admin but can read as suggestion author | 403 `forbidden` | 0 | no |
| Accept: live editor who cannot read the suggestion | 404 `not_found` | 0 | no |
| Accept: revoked actor, even if creator, admin, or author | 403 `forbidden` | 0 | no |
| Accept: suggestion decided; draft place; stale version; typed/text/presence conflict | 409 `suggestion_already_decided` / `place_not_published` / `conflict` / `field_conflict`, respectively | 0; suggestion stays pending when applicable | no |
| Accept: zero-row place update whose fallback re-read finds every condition now satisfied (a predicate flipped back: default locale restored, a temporary demotion reversed) | 409 `conflict` (retryable) | 0 | no |
| Accept: place missing/unpresentable; suggestion deleted or unreadable | 404 `not_found` | 0 | no |
| Accept: live result ineligible or category FK fails | 422 `unprocessable` | 0; suggestion stays pending | no |
| Accept: `slug` UNIQUE collision | 409 `conflict` | 0; suggestion stays pending | no |
| Accept: `source_url` CHECK fails | 400 `bad_request` | 0; suggestion stays pending | no |
| Reject: live creator/admin, pending suggestion, place published or draft | 200 | 1 `place_suggestions` (`rejected`) | no |
| Reject: live author promoted to admin before preflight | 200 | 1 `place_suggestions` (`rejected`) | no |
| Reject: live author-editor who is not creator/admin | 403 `forbidden` | 0 | no |
| Reject: live editor who cannot read the suggestion | 404 `not_found` | 0 | no |
| Reject: revoked actor; already-decided suggestion; invalid reason | 403 / 409 `suggestion_already_decided` / 400 `bad_request` | 0 | no |
| Reject: zero-row update whose re-read finds a live authorized actor and a still-pending suggestion (a predicate flipped back) | 409 `conflict` (retryable) | 0 | no |
| Withdraw: live author (`editor` or `admin`), pending suggestion, place published or draft | 200 | 1 `place_suggestions` (`withdrawn`) | no |
| Withdraw: live creator/admin who is not author | 403 `forbidden` | 0 | no |
| Withdraw: live editor who cannot read the suggestion | 404 `not_found` | 0 | no |
| Withdraw: revoked author; already-decided suggestion | 403 `forbidden` / 409 `suggestion_already_decided` | 0 | no |
| Withdraw: zero-row update whose re-read finds a live authorized actor and a still-pending suggestion (a predicate flipped back) | 409 `conflict` (retryable) | 0 | no |
| Retention job: matching expired suggestions | Internal success; delete only rows with `created_at < cutoff` | Matching `place_suggestions` rows only | no |
| Retention job: suggestions at or newer than cutoff | Internal success; no-op | 0 | no |
| List/read suggestions: admin sees all; creator sees own-place and own-authored suggestions; other editor sees own-authored only | 200 when readable; 403 with no live URL role; 404 for an unreadable scoped suggestion | 0 | no |

## Requirements

1. **Authorization and PATCH.** “Creator” means `places.created_by` equals the
   actor's role id; a place with no creator is admin-only when published, while a
   draft with no creator follows the same-destination editor scope. The route
   guard accepts `editor` and `admin`, but captures the role at request entry
   (`apps/api/src/middleware/auth.ts:158-179`); each place PATCH (draft or
   published) and each suggestion write (create, accept, reject, withdraw) must
   revalidate a live `editor_roles` row in the destination in SQL. No handler may deny or grant
   a role-dependent write based only on a stale `Principal.role`. A revoked
   creator, editor, author, or admin cannot commit. Preflight reads the live
   role: a fresh live denial (403 or 404) is final for that request, while a
   promotion that lands before preflight is honored. The guarded SQL still
   rechecks the role, so a revocation or demotion after preflight is caught. The
   denial log remains the
   structured `auth_forbidden` log, without email.

   For PATCH, look up and present the destination-scoped place first (the route
   returns 404 for a missing or unpresentable row; `apps/api/src/routes/v1/admin/places.ts:243-249`).
   On a published place, require live creator or admin before version, reviewed
   field, publishability, or no-op checks; drafts retain the same-destination
   editor scope. The versioned `UPDATE` must also carry the live authorization
   predicate. That creator/admin check is a fresh live preflight: its 403 is
   final for the request, a promotion before it is honored, and a demotion or
   revocation after it is caught by the `UPDATE`'s predicate. Every early exit
   on the repository path follows that same live-authorization precedence,
   including the repository's own second read
   (`packages/db/src/place-writes.ts:507-516`), which today returns stale before
   reaching the guarded `UPDATE`: on a published place, a live non-creator,
   non-admin gets 403 before any stale/version 409. A draft published between
   the route preflight and that read, or between that read and the `UPDATE`,
   therefore gives a non-creator editor 403, and gives its creator/admin 409
   because the version moved.

   D-28 moves authorization ahead only of the row-dependent checks (whether a
   review locale is stored or supplied, version, diff, and publishability);
   request-schema validation still runs first. Malformed JSON, wrong types,
   unknown fields, and a malformed `reviewed`/`reviewed_fields` shape are 400
   before the place lookup and the creator/admin check. A valid body that names
   a review locale neither stored nor supplied is row-dependent: 403 for an
   unauthorized published PATCH, 400 for an authorized one.

   On a zero-row PATCH, re-read the role and place and classify in this order:
   revoked role → 403; missing/unpresentable place → 404; published place with
   neither live creator nor admin → 403; stale version → 409; ineligible or
   otherwise differing result → 422; otherwise an authorized identical write is
   200 with the stored row and no version bump or audit row. The existing repository
   deliberately returns this no-op as `changed: []` (`packages/db/src/place-writes.ts:626-642`);
   its write-token audit is conditional on a changed row (`packages/db/src/place-writes.ts:586-624`).
   A no-op is never a bypass for authorization. Published results must remain
   publishable against live data. A PATCH audit row records `actor_role` from the
   live `editor_roles` row at the mutation, never the request-time `who.role`
   snapshot that `packages/db/src/place-audit.ts:112` writes today; SE-1 changes
   that insert so PATCH audit rows use the live role, matching Requirement 4 and
   plan SE-1 test 8. Existing PATCH constraints remain: `slug`
   collision → 409 `conflict`, unknown category → 422 `unprocessable`, invalid
   `source_url` → 400 `bad_request` (`packages/db/src/place-writes.ts:355-372`).

2. **Suggestion creation.** The POST body uses the PATCH shape and the version the
   editor saw, and reuses PATCH's destination-aware request validator
   (`packages/contracts/src/admin-place.ts:120-138`), including the default-locale
   refinement: a machine-translated flag on the default-locale entry is
   400. It also rejects `reviewed`, `reviewed_fields`, unknown fields, and an
   empty diff with 400. Request-schema validation runs first, as for PATCH, so a
   bad body is 400 even for a creator or admin, before the 409
   `direct_edit_allowed` check. Missing or unpresentable places return 404. A live
   creator or admin with a valid body gets 409 `direct_edit_allowed` before
   draft/version/diff/limit classification; that 409 is final for the request,
   while a demotion before preflight lets the request continue to the atomic
   `INSERT`, which rechecks the live role. A live non-creator editor may create
   only against a published place and matching version. The atomic `INSERT ...
   SELECT` requires the scoped published place and expected version,
   `places.created_by IS NULL OR places.created_by != :actorId`, a live
   `editor_roles` row with `role = 'editor'`, and fewer than 20 pending
   suggestions for that destination and author. On a zero-row insert, classify in
   this order: revoked role 403; missing/unpresentable place 404; live admin or
   creator 409 `direct_edit_allowed`; draft 409 `place_not_published`; stale
   version 409 `conflict`; pending count at least 20 gives 409
   `suggestion_limit_reached`; if the re-read finds none of these (a predicate
   flipped back, such as a reversed demotion), 409 `conflict` (retryable), never
   201.

   The `INSERT` enforces only the scoped published place, expected version, live
   non-creator `editor` role, and the pending limit. Row and live-data checks are
   advisory at POST: validate them at request time (unknown/foreign category,
   future `checked_at`, or an otherwise unpublishable result, including
   default-locale publishability → 422; invalid `source_url` → 400; a currently
   taken `slug` → 409 `conflict`), knowing they may go stale. Accept guarantees
   them against live data: a stale suggestion then gets 422 (ineligible result,
   missing category) or 409 `conflict` (taken slug) and stays pending. Creation
   writes no `content_audit` row.

   The per-field translation rule uses the effective flag
   `entry.machineTranslatedFields?.[field] ?? entry.machineTranslated`. If a
   locale's `name` or `summary` text is unchanged, its sent effective flag must
   equal the stored effective flag even if the sibling field changes; otherwise
   return 400 and store nothing. For example, fixing a French name to
   `machineTranslated: false` while retaining a translated summary requires
   `machineTranslated: true` and
   `machineTranslatedFields: { name: false, summary: true }`. The field structure
   is defined in `packages/core/src/domain.ts:88-105`.

3. **Stored diff.** Store only changed fields in `patch` and their pre-write values
   in `base`. Each top-level field (`slug`, `category_id`, `lat`, `lng`, `source`,
   `source_url`, `checked_at`, `license`) is one typed unit: strings and finite
   numbers compare by `===` with `-0` normalized to `0`; `checked_at` compares by
   epoch milliseconds, not ISO spelling, and is stored as epoch milliseconds.
   `content` is split by locale and field (`name` or `summary`), storing the field's
   text and effective translation flag. Unchanged sibling fields are omitted. If a
   locale was absent, store `base: null` for that locale and both fields in `patch`.
   No-op suggestions, including equivalent ISO timestamps and `-0`/`0`, are 400.

4. **Accept conflict and merge.** The strict JSON body is `{ version }` with a
   positive integer. For every stored non-content field, compare the current typed
   value with the typed value in `base`; any difference gives 409 `field_conflict`.
   For each localized content field, if `base` says the locale was absent, the
   locale must still be absent; otherwise the locale must still exist and that
   field's text must equal `base`. Text and presence are compared for content, but
   the current translation flag is ignored, so a flag-only review does not block
   acceptance. Every conflict leaves the suggestion pending.

   Apply only stored fields onto the current place, preserving concurrent edits to
   other fields, locales, and sibling text/flags. For each applied content field,
   set the suggested text and flag; recompute `machineTranslated = nameFlag ||
   summaryFlag`, include `machineTranslatedFields` only when the field flags differ,
   and omit it when they match. This follows the canonical normalization in
   `packages/db/src/place-writes.ts:172-192`.

   Place update, audit insert, audit guard, suggestion update, and suggestion guard
   are one D1 `batch`, in that order. Statement 1 updates only the destination-
   scoped, published place at the expected version; it sets `version + 1` and a
   unique `write_token`, and requires live creator/admin authorization, a live
   pending suggestion for that place and destination, and live publishability.
   Statement 2 inserts the audit row immediately after the place update, only when
   that update changed one row. It uses `entity_type = 'place'`, `action = 'update'`,
   route `POST /v1/admin/destinations/:slug/suggestions/:id/accept`, the live
   actor's `editor_roles.id` in `editor` as PATCH does, and `actor_role` from
   live `editor_roles`, never the request-time `who.role` snapshot: it uses the
   same `packages/db/src/place-audit.ts` insert SE-1 changes (today it writes
   `who.role` at `:112`). Its before/after summaries
   contain versions, changed column names and changed locale codes only, never
   content text or emails. Statement 3 guards the audit. Statement 4 marks the
   still-pending, destination-scoped suggestion `accepted`, with
   `decided_by_role_id` and `decided_at`; its `WHERE` also requires that the
   scoped place now carries this batch's `write_token`, so no token column is
   needed on the suggestion. Statement 5 guards the batch: if the place carries
   this batch's token but the matching audit row or the accepted suggestion
   decision is missing, it rolls back. If statement 1 matched zero rows, nothing
   else writes, and the request goes to the normal zero-row classification below.

   On a zero-row place update, write nothing and classify in this order: revoked
   role → 403; suggestion missing or unreadable under live permissions → 404;
   readable but not decidable (editor who is neither creator nor admin) → 403;
   already decided → 409 `suggestion_already_decided`; place missing or
   unpresentable → 404; draft → 409 `place_not_published`; stale version → 409
   `conflict`; any base conflict → 409 `field_conflict`; otherwise live result
   ineligible → 422 `unprocessable`. If the re-read instead finds every condition
   satisfied (a predicate flipped back: default locale restored, a temporary
   demotion reversed), return 409 `conflict` (retryable) and write nothing; a
   zero-row update is never answered 200. Preflight uses the same order and reads
   the live role: a fresh denial there (403/404) is final for the request, a
   promotion that lands before it is honored, and the guarded batch still
   rechecks the role for a revocation or demotion after it. A successful
   accept returns the updated place at version + 1. There is no successful no-op
   accept: a stored value already equal to `patch` differs from `base` and conflicts;
   a repeated accept is already decided.

   Map SQL constraints without committing any part of the batch: slug UNIQUE
   collision → 409 `conflict`; category FK failure → 422 `unprocessable`;
   `source_url` CHECK failure → 400 `bad_request`. The suggestion stays pending
   and no audit row remains on every failure.

5. **Reject and withdraw.** Both require JSON bodies and change only
   `place_suggestions`; they are allowed whether the linked place is published or
   draft, regardless of its version or other fields, and write no audit row. Reject
   accepts `{}` or `{ reason }`, where `reason` is one of `outdated`, `inaccurate`,
   `duplicate`, `incomplete`, `off_topic`, or `other`; free text/unknown values are
   400. Withdraw accepts only `{}`. Both successful routes return the updated
   suggestion including pseudonymous `author_role_id` and `decided_by_role_id`.

   Reject changes a pending suggestion only when the live actor is the place
   creator or admin, setting `status = 'rejected'`, optional reason,
   `decided_by_role_id`, and `decided_at`. Withdraw changes a pending suggestion
   only when the live actor is its author, whether the live role is `editor` or
   `admin`; set `status = 'withdrawn'`, `decided_by_role_id = author_role_id`, and
   `decided_at`. Re-read and classify zero-row results in this order: revoked role
   403; missing or unreadable suggestion 404; readable but not permitted to decide
   (an author rejecting who is neither the place creator nor a live admin;
   creator/admin withdrawing another's suggestion) 403; already decided 409
   `suggestion_already_decided`. If the re-read instead finds a live authorized
   actor and a still-pending suggestion (a predicate flipped back), return 409
   `conflict` (retryable), write nothing, and never answer 200. A deleted
   suggestion returns 404.

6. **Limits and visibility.** There are at most 20 pending suggestions per
   `(destination_id, author_role_id)`. Old pending suggestions still count until
   rejected, withdrawn, or purged; the admin screen marks suggestions that cannot
   currently be accepted. Parallel inserts cannot exceed the limit because the
   pending count is part of the atomic insert. Lists use keyset pagination with
   optional `status`, `limit` 1–100 (default 50), and opaque base64url `cursor`;
   return `next_cursor`. An admin sees all destination suggestions, a creator sees
   suggestions for their places and ones they authored, and another editor sees
   only ones they authored.

7. **Audit, isolation, and exposure.** Only writes that mutate `places` (PATCH and
   Accept) create a `content_audit` row with `entity_type = 'place'` and
   `action = 'update'`. Suggestion creation, rejection, withdrawal, and retention
   deletion do not mutate published content and write no audit row. Every query is
   destination-scoped; a foreign destination id is the same 404 as a missing id,
   as is an unreadable suggestion. Admin write routes use `jsonWrite`
   (`Sec-Fetch-Site: cross-site` → 403; non-JSON → 400) and return
   `Cache-Control: private, no-store`. No public route returns a suggestion or its
   existence. Responses and logs never contain an email.

8. **Retention and personal data.** Store role ids, never an email. Keep every
   suggestion, pending included, for 24 UTC calendar months from `created_at`; the
   cutoff is the same month/day two years earlier, clamped to the last day of the
   month when needed (for example, Feb 29 clamps to Feb 28), and delete strictly
   when `created_at < cutoff`. `decided_at` never extends retention. Prune through
   destination-scoped repository methods, not raw database access; use a
   `(destination_id, created_at)` index, an injected clock, and the scheduled
   handler. D-17 audit pruning remains separate: it uses `content_audit.occurred_at
   < cutoff` and a `(destination_id, occurred_at)` index. Keep the job within D-23's
   50-query invocation budget. The job must work before real editors use the system.

## Design

`place_suggestions` has `id TEXT PRIMARY KEY` (UUID),
`destination_id TEXT NOT NULL REFERENCES destinations(id)`, `place_id TEXT NOT NULL`,
`author_role_id TEXT NOT NULL` with a nonblank CHECK, non-empty object JSON `patch`
and `base`, `status` in `pending | accepted | rejected | withdrawn`, optional `reason`,
`created_at INTEGER NOT NULL`, `decided_by_role_id`, and `decided_at`. Add
`UNIQUE(destination_id, id)` and
`FOREIGN KEY (destination_id, place_id) REFERENCES places(destination_id, id)`;
both FK columns are `NOT NULL`, since SQLite `MATCH SIMPLE` otherwise permits a
NULL to bypass the composite check. Role ids are not foreign keys, as with
`places.created_by`.

The reason CHECK permits only `outdated | inaccurate | duplicate | incomplete | off_topic | other`, and only for rejected rows. A decision CHECK requires pending
rows to have no decision fields or reason; decided rows require a nonblank
`decided_by_role_id` and positive integer `decided_at`; withdrawn rows require
`decided_by_role_id = author_role_id`. Add destination-leading indexes on
`(destination_id, author_role_id, status)`, `(destination_id, place_id, status)`,
`(destination_id, status, id)`, and `(destination_id, created_at)`. SE-4 also adds
`content_audit(destination_id, occurred_at)` for D-17 pruning.

Add these 409 codes to `ERROR_CODES` in `packages/contracts/src/envelope.ts`:
`direct_edit_allowed`, `place_not_published`, `suggestion_limit_reached`,
`suggestion_already_decided`, and `field_conflict`. Stale version and slug collision
use existing `conflict`. SE-3 adds every code to all six
`apps/api/src/i18n/error-codes.{en,pt-BR,es,fr,nl,de}.json` catalogs, as required by
the catalog completeness test and D-14.

Routes under `/v1/admin/destinations/:slug` (all use `requireRole("editor")`,
`private, no-store`, and are registered in `ROUTE_TABLE` and `OPERATIONS`; all POST
routes use `jsonWrite`):

| Route | Request body / query | Answer |
| --- | --- | --- |
| `POST /places/:placeId/suggestions` | PATCH body without `reviewed`/`reviewed_fields` | 201 with created suggestion |
| `GET /suggestions?status=&limit=&cursor=` | — | 200 with page and `next_cursor` |
| `GET /suggestions/:id` | — | 200 with proposed `patch`/`base` and current place |
| `POST /suggestions/:id/accept` | `{ version }` | 200 with updated place (`adminPlaceDataSchema`) |
| `POST /suggestions/:id/reject` | `{}` or `{ reason }` | 200 with updated suggestion |
| `POST /suggestions/:id/withdraw` | `{}` | 200 with updated suggestion |

The API returns error codes, not localized prose. SE-3 adds all new error-code keys
to all six catalogs; 07-8 adds admin UI strings in all six locales. D-27 records the
current published-place PATCH scope; D-28 replaces it if D-28 is approved.
