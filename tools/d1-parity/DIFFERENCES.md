# D1 parity differences

Where real workerd D1 (miniflare 4.20260730.0, workerd 1.20260730.1) and the
node:sqlite stand-in disagree. Observed 2026-12-06. Each row is encoded in
`d1Divergences` (packages/testing/src/cases/index.ts): the stand-in side runs
in the root Vitest project and the workerd side in `pnpm test:parity`, so a
change on either engine fails a test until this file is updated.

| Behaviour | workerd D1 | Stand-in | Action |
| --- | --- | --- | --- |
| `exec("CREATE TABLE a (x); CREATE TABLE b (y);")`, two statements on one line | `count: 1`; both tables are created | `count: 2`; both tables are created | Recorded. Do not assert `exec().count` for multi-statement text |
| `exec` of one statement spanning lines | Rejected: `D1_EXEC_ERROR ... incomplete input` (exec splits on newlines) | Accepted, `count: 1` | Recorded. Write each `exec` statement on one line; the stand-in is more lenient here |
| `PRAGMA foreign_keys=OFF` | Accepted, but foreign keys stay enforced on the next statement | Rejected (every PRAGMA, ATTACH and DETACH) | Recorded. drizzle-kit D1 migrations may emit PRAGMA lines, so 07-1a may need an allow-list entry in the stand-in |
| `batch([])` message | `No SQL statements detected.` | Same, since this round (it was `batch() needs at least one statement`) | Aligned, red test first |
| Transaction text error | `To execute a transaction, please use the state.storage.transaction() ... SAVEPOINT statements` | `interactive transactions are not supported by D1 ...` | Cases match `/transaction\|SAVEPOINT/i` on both |
| Arity error | `Wrong number of parameter bindings for SQL query.` | Same text plus `: expected N, got M` | Cases match `/parameter bindings\|bound param/i` |
| `sqlite_master` | Holds a `_cf_METADATA` table | Does not | Cases filter `_cf_%` and `sqlite_%` |

Also observed on workerd: `PRAGMA foreign_keys` (read), `PRAGMA table_info(t)`
and `PRAGMA defer_foreign_keys=ON` are accepted; the stand-in rejects all of
them.

All other shared cases pass on both engines. Not covered by a case yet
(stand-in only, checked against the D1 limits page, not against workerd):
100 bound parameters, 100,000-byte statements and the per-invocation query
count. `meta.rows_read` is a lower bound on the stand-in.
