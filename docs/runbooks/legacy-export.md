# Legacy export runbook (owner-run)

> Phase 01 deliverable (task 01-6, PR 01-6). This replaces the Phase 00
> stub at the same path. Every command below is **unverified until the
> owner runs them** — no agent has executed or validated any of them
> against the live project. The phase file's proposed
> `docs/legacy/export-runbook.md` path is not used; this file is the
> runbook of record.

- Written 2026-11-22 against legacy baseline
  `c0c99077593a870ba4295798f0471a66288a6c4c`.
- Revised 2026-12-17 for the Phase 09 approval preflight (step 0) and
  same-snapshot procedure; the legacy baseline is unchanged.
- Who runs it: **the owner, and only the owner**
  ([approval list item 8](../security/APPROVAL-LIST.md)). Agents never run
  the export, never hold or transmit the Supabase service key or any
  legacy credential, and never write to `luandro/cotiju-app` or its
  database.
- What may enter this repository afterwards: **sanitized aggregate evidence only**,
  recorded in [docs/legacy/extraction-matrix.md](../legacy/extraction-matrix.md).
  Nothing else — no rows, no media, no credentials, no export file paths
  with sensitive content.

## Step 0 — Approval preflight (before step 1)

Running this runbook as the owner, and taking the backup before the
export, do not replace the approvals that Phase 09 unit 09-3 requires.
Before step 1, check each gate in the 09-3 row of the
[Phase 09 Approval matrix](../features/phase-09-migration-pilot/plan.md#approval-matrix)
and the 09-3 row of its
[Dependency audit](../features/phase-09-migration-pilot/plan.md#dependency-audit).
Record a link to each recorded owner approval, or an explicit "trigger
absent" disposition for each conditional gate, in the owner-held receipt.
If any gate is missing, stop here; do not take the backup.

1. **D-11 scope (09-2).** The rights rulings, approved capture filters and
   column allowlists with the candidate key fields are recorded.
2. **Legacy production (item 8).** Approval covers the backup/PITR,
   restorability check, read-only admin/anonymous counts and allowlisted
   export, before any backup or source access.
3. **Cloud operations (item 11).** Approval covers the backup/PITR operation
   and any isolated scratch project or restore, before that operation.
4. **Personal data (item 13).** Approval covers the restricted backup and
   restore and owner-only processing of the source for counts and export,
   before backup or source access, even though the exported columns exclude
   personal data.
5. **Credentials and D-12 (item 2).** The legacy key rotation is done, or
   its explicit deferral is recorded in the 09-3 receipt and
   [docs/human-todo.md](../human-todo.md), before backup or capture access.
   Any other credential action needs approval before it occurs.
6. **Conditional spend (item 5).** If backup/PITR verification or a scratch
   restore needs a paid or payment-method service, approval comes before
   enabling it. Otherwise record that the trigger is absent.
7. **Grants: verification only (item 3).** Step 2 only verifies the existing
   owner login and anonymous-role membership. No change to legacy login
   grants or role membership is in scope: item 8 keeps legacy production
   read-only, and an item-3 approval cannot turn a grant change into an
   export step. Agents never grant access. If the existing grants or role
   membership cannot support step 2, stop here; missing membership blocks
   capture.

## Step 1 — Backup gate (nothing proceeds before this)

Start only after the step 0 preflight is complete. No export step
proceeds before this backup gate.

1. In the Supabase dashboard, take a backup or point-in-time snapshot of
   the project (Storage included if dashboards allow it).
2. Verify the backup is restorable (restore to a scratch project or use
   the dashboard's verified-restore indicator). An unverified backup does
   not open the gate.
3. Record the confirmation date and method in the owner-held backup receipt
   before creating any export artifact. The receipt, not a docs merge, opens
   the backup gate. After reconciliation, the separate aggregate-only docs
   PR (09-3d) replaces the extraction matrix’s `Backup gate: deferred by
   owner…` header with the sanitized confirmation date and method.

## Step 2 — Prepare one owner-held read-only capture

Use an existing authorized PostgreSQL login in one `psql` session. The
session login must be able to read the full inventoried tables without
row-level security (RLS) filtering and switch to the actual legacy
anonymous role. Confirm the capture login has membership in that role
that permits `SET LOCAL ROLE`. Confirm the anonymous role, grants, policies
and public request context from the legacy setup; use the same anonymous request
settings that affect policies, with no authenticated user claims. A
SELECT grant alone does not establish full visibility, and an admin
query with a guessed visibility filter is not an anonymous count.

Work from an empty owner-controlled directory on an encrypted volume,
outside every repository. Save its absolute path in `capture_dir` in the
owner’s shell and keep it for step 5. Start `psql` from that directory
so step 4 writes the CSVs there. Keep credentials with the owner and never use
the legacy service key. If you cannot establish both read contexts in
one session, stop; separate dashboard counts and CSV sessions do not
satisfy this gate. Do not change grants or role membership to make it
work (step 0, item 7): missing membership blocks capture.

## Step 3 — Count admin and anonymous rows on one snapshot

In that session, enable `\set ON_ERROR_STOP on` and start the capture:

```sql
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL row_security = off;
SELECT transaction_timestamp(), pg_current_snapshot();
```

Record the timestamp and snapshot in the restricted manifest. With
`row_security = off`, PostgreSQL errors rather than silently applying an
RLS policy to the admin counts. Run the full inventory count (unverified
until the owner runs it):

```sql
select 'admin_audit_log' as table, count(*) from admin_audit_log
union all select 'admin_users', count(*) from admin_users
union all select 'audit_log', count(*) from audit_log
union all select 'beach_locations', count(*) from beach_locations
union all select 'boat_schedules', count(*) from boat_schedules
union all select 'business_edit_audit', count(*) from business_edit_audit
union all select 'business_photos', count(*) from business_photos
union all select 'event_updates', count(*) from event_updates
union all select 'events', count(*) from events
union all select 'location_reviews', count(*) from location_reviews
union all select 'moto_taxi_drivers', count(*) from moto_taxi_drivers
union all select 'owner_requests', count(*) from owner_requests
union all select 'photo_likes', count(*) from photo_likes
union all select 'place_edit_suggestions', count(*) from place_edit_suggestions
union all select 'place_reviews', count(*) from place_reviews
union all select 'place_suggestions', count(*) from place_suggestions
union all select 'places', count(*) from places
union all select 'profiles', count(*) from profiles
union all select 'rate_limits', count(*) from rate_limits
union all select 'review_comments', count(*) from review_comments
union all select 'tide_data', count(*) from tide_data
union all select 'user_photos', count(*) from user_photos
union all select 'weather_data', count(*) from weather_data
order by 1;
```

Also count each approved candidate query in the admin context, using
exactly the same table and row filters that will feed its CSV in step 4.
Record the final filter and explicit column allowlist for each query.
Require the legacy record ID and any other columns needed to reconstruct
the Phase 09 candidate key (source/entity and record ID, with source/entity
identified by the manifest when constant for the file). Stop before capture
if the approved allowlist cannot supply the key without prohibited fields.

Without leaving the transaction, enable `SET LOCAL row_security = on`
and run `SET LOCAL ROLE` with the actual verified legacy anonymous role
name (quote it as a SQL identifier if needed). Apply the verified anonymous
request context with transaction-local settings, then run `SELECT current_user;`
and confirm it matches the verified role. Stop without running or recording
anonymous counts if the switch fails or the role does not match.
Record tables known to deny SELECT as **inaccessible**, not zero, without
querying them. Count each accessible table individually, including the
candidate-filtered subset under the same policies where accessible.
Individual counts do not isolate statement errors in the shared PostgreSQL
transaction. On an unexpected error, roll back and restart the capture
unless an explicit savepoint procedure was used and rolls back to a
savepoint established before the failing statement.
Historical anonymous counts in the
extraction matrix are context only, not reconciliation evidence.

## Step 4 — Export the approved candidate queries on that snapshot

In the same session and transaction, restore the original login with
`RESET ROLE`, restore any request settings changed for the anonymous
counts and set `SET LOCAL row_security = off` again. Export only the
approved subset of the extraction matrix's `data` tables (currently
`places` and `boat_schedules`). Review explicit column allowlists for
both tables against the live schema and the
[privacy classification](../legacy/privacy-classification.md). Never
select `business_phone`, `business_email`, `owner_id`, `created_by`, or
other personal or uncleared fields; do not use `SELECT *` or include new
columns automatically.

For each approved table, run `\copy` in that session with the exact
candidate query counted in step 3, writing a named local CSV with
`WITH (FORMAT csv, HEADER true)`. Record the reported `COPY` row counts,
then `COMMIT` after the last copy. The capture is complete only
after psql reports `COMMIT` for that transaction; an error,
`ROLLBACK` or a session that ends without `COMMIT` leaves it
incomplete. Do not reconnect between counts and copies. If a query,
copy or transaction fails, stop and discard the incomplete capture as evidence (local CSVs can survive a rollback).
Restart all counts and copies together on a new snapshot after the
owner resolves the failure. A header-only CSV is valid only for an
explained zero-row candidate set.

## Step 5 — Record counts and checksums (owner-run, unverified)

Count the exported records with a CSV-aware tool (quoted fields may
contain newlines, so counting lines is wrong) that fails explicitly on
a missing header or malformed CSV (a parse error or a record whose field
count differs from the header) instead of leaving it to reconciliation, and hash exactly the two
expected files — never a glob over whatever happens to exist. Run
this step only after step 4's session reported a successful `COMMIT`.
The subshell exits at the first failed count or checksum command
without closing your terminal; on failure, stop the run and discard
any partial `sha256sums.txt`:

```bash
(
  set -uo pipefail
  cd -- "${capture_dir:?Set capture_dir to the directory chosen in step 2}" || exit 1
  for t in places boat_schedules; do
    python3 - "$t" <<'PY' || exit 1
import csv, sys
t = sys.argv[1]
try:
    with open(f"{t}.csv", newline="", encoding="utf-8") as fh:
        rows = csv.reader(fh, strict=True)
        header = next(rows, None)
        if not header or not any(header):
            sys.exit(f"{t}: missing CSV header: stop")
        n = 0
        for row in rows:
            if len(row) != len(header):
                sys.exit(f"{t}: malformed CSV at line {rows.line_num}: "
                         f"{len(row)} fields, header has {len(header)}: stop")
            n += 1
except (csv.Error, UnicodeDecodeError) as e:
    sys.exit(f"{t}: malformed CSV: {type(e).__name__}: stop")
print(f"{t}: {n} data rows")
PY
  done
  sha256sum places.csv boat_schedules.csv | tee sha256sums.txt || exit 1
) || { echo "count or checksum failed: stop" >&2; false; }
```

The example assumes both currently allowlisted tables were approved.
If scope is narrower, count and hash only the exact approved filenames.
Require each CSV record count to equal the same-snapshot admin candidate
count and the `COPY` row count. Verify each CSV header includes the
required key columns and that every row has a complete, unique candidate key.
A missing file, missing or duplicate key, or mismatch stops the run.

## Step 6 — Reconcile and record the manifest (owner-held)

Keep `manifest.txt` with the export. Record capture time and snapshot,
Supabase project ref, baseline commit
`c0c99077593a870ba4295798f0471a66288a6c4c` and tool versions. For each
inventoried table record the admin and anonymous counts (or anonymous
access status) and explain any visibility delta by grant or policy. For
each exported table also record the approved columns and filters, admin
candidate count, anonymous candidate count or access status, `COPY`
count, CSV record count and checksum. Explain any admin-to-candidate
delta by the approved export scope. The manifest's exported row count
must equal the admin candidate count and CSV record count. Stop before
dry-run if any delta is unexplained or if counts or checksums do not
reconcile. Record the owner resolution or repeat the entire capture;
never substitute counts from a different snapshot.

## Step 7 — Storage and cleanup

- Move the export directory to its permanent owner-chosen encrypted
  location. It is never committed, attached to a PR, uploaded or pasted
  into any chat or agent session.
- Agents receive only: the counts (steps 3 and 5) and checksums (step 5).
  Phase 09 unit 09-3 ends with owner-held evidence and has no PR. Under
  owner review, 09-3d lands the sanitized backup confirmation, aggregate
  counts, access status and non-sensitive delta explanations in the
  extraction matrix, replacing `owner export: pending`. Never include
  the manifest itself, row-level evidence or sensitive references. The
  docs PR is not a prerequisite for the owner’s verification work.
- The final verification-matrix export (Phase 09 unit 09-10m, verdict
  per record and batch per verdict) joins this encrypted custody after
  the last batch and drill outcome. Link only its sanitized receipt
  (date, aggregate counts, checksum and custody reference).

## Static-file counts (owner-run; no database, no export files)

The extraction matrix's four static `data` rows (`locations.ts`,
`beachLocations.ts`, `pt.json`, `en.json`) also carry `owner export:
pending` row counts. They never pass through the export directory; the
owner counts them once in the legacy checkout at baseline
`c0c99077593a870ba4295798f0471a66288a6c4c` (unverified until the owner
runs it):

```bash
cd <legacy-checkout>   # at the baseline commit above
grep -cE '\bid[[:space:]]*:' src/data/locations.ts        # entry count (audit: 13)
grep -cE '\bid[[:space:]]*:' src/data/beachLocations.ts   # entry count (audit: 4)
jq '[.. | strings] | length' src/i18n/locales/pt.json     # translated string count
jq '[.. | strings] | length' src/i18n/locales/en.json
```

Record each number and its counting command at the named baseline in the
extraction matrix via 09-3d. If cleared static records supply candidate
keys, the owner binds their versioned key inventory to the capture by
reference to a restricted static register kept outside the database
export directory and git. If a command matches nothing or a count
disagrees with the audit's expectation (13 and 4 above), stop and record
the discrepancy instead of switching commands until a nicer number appears.

## What is never exported (regardless of counts)

- `auth.*` — account data is out of scope entirely.
- All personal-data classes in
  [privacy-classification.md](../legacy/privacy-classification.md):
  profiles, phones, user photos, ownership documents, reviews, audit
  tables, suggestions.
- Media buckets `user-photos`, `place-suggestions`, `ownership-documents`.
- The OCA tide dataset and any API-cached content (rights unknown).
- Secrets: the service key, legacy `.env` values, bundled `VITE_*` keys
  (D-12).

## If something goes wrong

- Errors, or a table returning zero rows where rows were expected: stop,
  record what happened in the manifest, escalate to the owner's own notes.
  Never retry with elevated
  credentials (service key) — that is the one forbidden fix.
- Unexplained deltas or mismatched candidate, copy, CSV or manifest
  evidence stop the handoff (step 6).
