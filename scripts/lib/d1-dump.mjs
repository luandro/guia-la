// Local D1 export helpers (07-10). Everything here reads a source SQLite
// handle; nothing writes to it. The dump is the `wrangler d1 export` shape and
// the manifest records per-table row digests plus a schema digest, so a
// restore drill compares content and constraints, not just counts.

/** Bump only with a matching restore-drill change: manifests are versioned. */
export const DUMP_FORMAT = 1;

/** A value or schema object that cannot be exported faithfully. */
export class DumpError extends Error {
  /**
   * @param {"virtual_table" | "nul_in_text" | "bad_value"} code
   * @param {string} message
   * @param {string} [table]
   */
  constructor(code, message, table) {
    super(message);
    this.name = "DumpError";
    this.code = code;
    if (table !== undefined) this.table = table;
  }
}

/**
 * Every user schema object with its SQL, in creation order: no SQLite
 * internals (sqlite_sequence and friends) and no D1 bookkeeping (_cf_*).
 */
export function userObjects(db) {
  return db
    .prepare(
      "SELECT type, name, tbl_name, sql FROM sqlite_master" +
        " WHERE sql IS NOT NULL" +
        " AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*'" +
        " ORDER BY rowid",
    )
    .all();
}

/** Every user table, including sqlite_sequence when AUTOINCREMENT created it. */
export function dataTables(db) {
  return db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table'" +
        " AND name NOT GLOB '_cf_*'" +
        " AND (name NOT GLOB 'sqlite_*' OR name = 'sqlite_sequence')" +
        " ORDER BY rowid",
    )
    .all()
    .map((row) => row.name);
}

export function sha256(text) {
  void text;
  throw new Error("07-10 not implemented");
}

export function tableDigest() {
  throw new Error("07-10 not implemented");
}

export function buildManifest() {
  throw new Error("07-10 not implemented");
}

export function dumpSql() {
  throw new Error("07-10 not implemented");
}
