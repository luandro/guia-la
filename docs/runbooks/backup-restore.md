# Backup and restore

## Purpose

The 07-10 local drill. `scripts/export-d1.mjs` writes a full SQL dump and a
manifest of a local SQLite database (the `d1 export` stand-in while no remote
D1 exists), and `scripts/restore-drill.mjs --target scratch` restores that dump
into a fresh scratch database and verifies it. Nothing here needs a Cloudflare
account, a network call or a `wrangler.toml`.

The manifest records, per table, the row count and a SHA-256 over sorted
type-tagged rows, and per schema object (table, index, trigger, view) a SHA-256
of its `CREATE` SQL. The drill therefore catches an altered value with the
same row count, a deleted row, a dangling foreign key and a changed CHECK
constraint, not only a changed count.

## Local drill

Build the A/B fixture, export it and drill it in one run (the drill's A/B
expectations come from the seed, not from the restored database):

    pnpm backup:drill:demo

Export any local SQLite file (a test database, or a local `.wrangler` D1 file):

    pnpm backup:export --db /path/to/source.sqlite --out /path/to/backup-dir

`--out` gets one `backup-<UTC>/` directory holding
`backup-<UTC>.sql` and `backup-<UTC>.manifest.json`. The directory is `0700`
and both files are `0600` (they hold every tenant's data, editor and audit
included). The pair is published with a single directory rename, so a reader
never sees half a backup; an export whose stamp already exists refuses
(exit 2) instead of overwriting.

Restore and verify a dump:

    pnpm backup:drill --dump /path/to/backup-dir/backup-20261206T120000Z/backup-20261206T120000Z.sql \
      [--manifest /path/to/manifest.json] [--keep]

Or point at a published backup directory (exactly one `.sql` in it):

    pnpm backup:drill --backup /path/to/backup-dir/backup-20261206T120000Z [--keep]

`--manifest` defaults to the dump path with `.sql` replaced by
`.manifest.json`. `--keep` leaves the scratch directory for inspection.

Exit codes:

| code | meaning |
| --- | --- |
| 0 | every check passed |
| 1 | a verification failure: restore, integrity_check, foreign_key_check, table set, rows, checksum, schema or tenancy |
| 2 | an input problem: target other than `scratch`, a missing file, an invalid manifest, a virtual table in the dump, or an export that refuses to overwrite |

Failures go to stderr as `restore-drill: FAIL <check> <table>: <detail>`,
followed by `restore-drill: FAILED (<n>)`. Success prints
`restore-drill: OK (<n> tables, <m> rows, crossRows 0)`.

Sample output (2026-12-06, node v22.22.3, SQLite 3.51.3):

    $ pnpm backup:drill:demo
    export-d1: 14 tables, 28 rows, format 1 (sqlite 3.51.3)
    restore-drill: OK (14 tables, 28 rows, crossRows 0)

## What the drill proves and does not prove

For this dump it proves: every stored value round-trips with its storage class
(the digest is type-tagged, `-0` keeps its sign), the schema (columns, CHECKs,
foreign keys, unique indexes, triggers) is identical, `PRAGMA integrity_check`
is `ok`, `PRAGMA foreign_key_check` returns no rows, and both destinations
read only their own rows through `createRepositoryContext`. Every table the
repository exposes is compared with the raw restored rows, and shared
natural keys (the same place slug, tide station and source in two tenants)
resolve to the owning tenant and to the expected row id, never to the other
one. Every table with a `destination_id` column (matched case-insensitively,
generated columns included) must be read by the probe or listed as
checksum-only (`content_audit`, `editor_roles`), so a new scoped table cannot
slip through. An empty repository read cannot pass: the expected keys come
from the restored database, and the demo passes the A/B fixture expectations
from the seed.

The export refuses text with an embedded NUL (node:sqlite would silently
truncate it at the NUL), a virtual table, and an existing backup stamp. The
drill refuses a virtual table in the dump before it loads anything, whether or
not the SQLite build has the module.

It does not prove: that a real `wrangler d1 export --remote` file restores (the
source here is `node:sqlite`, not D1/workerd); R2 retention, the nightly
Workflow or a scheduled drill (owner items); or repository reads of
`content_audit`, `editor_roles`, `migrations_log` and `sqlite_sequence`, which
have no repository access and are covered by the checksum only.

Dumps and manifests hold editor and audit data. They stay outside git (tests
use temp directories) and are never committed or attached to a PR.

## Owner-only remote path

Each step needs a recorded owner yes
([APPROVAL-LIST.md](../security/APPROVAL-LIST.md)):

- Create the R2 backup bucket. R2 needs a payment method (spending item 5).
- Write the nightly D1 export Workflow to R2, modeled on the documented
  example in
  [phase-07.md](../../planning/src/phases/phase-07.md).
- Configure 30-day retention as an R2 lifecycle rule.
- Approve any scheduled drill workflow under `.github/workflows/`.
- Run a quarterly human-witnessed drill.
- Run a first `wrangler d1 export --remote` against staging, then this drill on
  it, and keep the output.
- Run the `d1 export` virtual-table refusal demo on a scratch remote D1.
- Time Travel stays an incident tool and is never the drill.

## Latest evidence

- 2026-12-08, worktree `p07-10`, green commit `dadd780`, node v22.22.3, SQLite
  3.51.3:

      $ pnpm backup:drill:demo
      export-d1: 14 tables, 28 rows, format 1 (sqlite 3.51.3)
      restore-drill: OK (14 tables, 28 rows, crossRows 0)

  (The `ExperimentalWarning: SQLite is an experimental feature` line node
  prints on stderr is omitted.)
