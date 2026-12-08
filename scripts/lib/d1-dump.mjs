// Local D1 export helpers (07-10). Everything here reads a source SQLite
// handle; nothing writes to it. The dump is the `wrangler d1 export` shape and
// the manifest records per-table row digests plus a schema digest, so a
// restore drill compares content and constraints, not just counts.
import { createHash } from "node:crypto";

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

/** SQL identifier, quoted the way SQLite quotes it. */
const quoteIdent = (name) => '"' + name.replaceAll('"', '""') + '"';

const hex = (bytes) => Buffer.from(bytes).toString("hex");

export function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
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

/** Stored (non-generated, non-hidden) columns, in declaration order. */
function columnsOf(db, table) {
  return db
    .prepare("PRAGMA table_xinfo(" + quoteIdent(table) + ")")
    .all()
    .filter((column) => column.hidden === 0)
    .map((column) => column.name);
}

/**
 * Rows as arrays in column order, integers as bigint: a 64-bit id must not be
 * rounded into a different value.
 *
 * node:sqlite converts a TEXT value to JS up to its first NUL byte, silently:
 * `a<NUL>b` becomes "a". The check runs in SQL, where the full bytes are
 * visible, before any conversion, so a truncated value can never reach the
 * dump or the digest. (A NUL inside a BLOB is fine: blobs are hex-encoded.)
 */
function readRows(db, table, columns, order = "") {
  if (columns.length > 0) {
    const suspicious = columns
      .map(
        (column) =>
          "(typeof(" +
          quoteIdent(column) +
          ") = 'text' AND instr(" +
          quoteIdent(column) +
          ", char(0)) > 0)",
      )
      .join(" OR ");
    const { n } = db
      .prepare(
        "SELECT count(*) AS n FROM " +
          quoteIdent(table) +
          " WHERE " +
          suspicious,
      )
      .get();
    if (Number(n) > 0) {
      throw new DumpError(
        "nul_in_text",
        "text contains a NUL byte (table " +
          table +
          "): JS would truncate it at the NUL",
        table,
      );
    }
  }
  const stmt = db.prepare(
    "SELECT " +
      columns.map(quoteIdent).join(", ") +
      " FROM " +
      quoteIdent(table) +
      order,
  );
  stmt.setReadBigInts(true);
  stmt.setReturnArrays(true);
  return stmt.all();
}

/** Number to SQL/JSON text; -0 keeps its sign, which String() drops. */
const numberText = (value) => (Object.is(value, -0) ? "-0" : String(value));

/** Type-tagged cell: a value, its storage type or a column name change is a new digest. */
function tag(value) {
  if (value === null) return ["n"];
  if (typeof value === "bigint") return ["i", value.toString()];
  if (typeof value === "number") return ["r", numberText(value)];
  if (typeof value === "string") return ["t", value];
  if (value instanceof Uint8Array) return ["b", hex(value)];
  throw new DumpError("bad_value", "unsupported value type " + typeof value);
}

/**
 * Content digest of one table: sorted type-tagged row lines under the column
 * names. Row order and duplicates do not matter; every value does.
 */
export function tableDigest(db, table) {
  const columns = columnsOf(db, table);
  const lines = readRows(db, table, columns).map((row) =>
    JSON.stringify(row.map(tag)),
  );
  lines.sort();
  return {
    rows: lines.length,
    sha256: sha256(JSON.stringify(columns) + "\n" + lines.join("\n")),
  };
}

export function buildManifest(db, now) {
  // Null prototypes: a table named __proto__ must be an own key, not a
  // prototype assignment that silently disappears from the manifest.
  /** @type {Record<string, { rows: number; sha256: string }>} */
  const tables = Object.create(null);
  for (const table of dataTables(db)) tables[table] = tableDigest(db, table);
  /** @type {Record<string, string>} */
  const schema = Object.create(null);
  for (const object of userObjects(db)) {
    schema[object.type + ":" + object.name] = sha256(object.sql);
  }
  return {
    format: DUMP_FORMAT,
    createdAt: now.toISOString(),
    sqliteVersion: db.prepare("SELECT sqlite_version() AS v").get().v,
    tables,
    schema,
  };
}

/** SQL literal for a stored value, preserving its storage class. */
function literal(value, table) {
  if (value === null) return "NULL";
  if (typeof value === "bigint") return value.toString();
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new DumpError("bad_value", "non-finite number " + value, table);
    }
    const text = numberText(value);
    // A REAL that happens to be integral must stay REAL after the round trip.
    return /[.eEn]/.test(text) ? text : text + ".0";
  }
  if (typeof value === "string") {
    if (value.includes("\0")) {
      throw new DumpError(
        "nul_in_text",
        "text contains a NUL byte, which a SQL literal cannot carry",
        table,
      );
    }
    return "'" + value.replaceAll("'", "''") + "'";
  }
  if (value instanceof Uint8Array) return "X'" + hex(value) + "'";
  throw new DumpError("bad_value", "unsupported value type " + typeof value);
}

function insertStatements(db, table) {
  const columns = columnsOf(db, table);
  const order = " ORDER BY " + columns.map((_, i) => i + 1).join(", ");
  const names = columns.map(quoteIdent).join(",");
  return readRows(db, table, columns, order).map(
    (row) =>
      "INSERT INTO " +
      quoteIdent(table) +
      " (" +
      names +
      ") VALUES(" +
      row.map((value) => literal(value, table)).join(",") +
      ");",
  );
}

/**
 * Full SQL dump in the `wrangler d1 export` shape: tables and their rows
 * first, sqlite_sequence reset and refilled, then indexes, triggers and views.
 * Throws DumpError for a value it cannot write faithfully.
 */
export function dumpSql(db) {
  const objects = userObjects(db);
  const tables = dataTables(db);
  const createOf = new Map(
    objects.filter((o) => o.type === "table").map((o) => [o.name, o.sql]),
  );
  const out = [
    "-- guia.la local D1 export, format 1",
    "PRAGMA defer_foreign_keys=TRUE;",
  ];
  for (const table of tables) {
    if (table === "sqlite_sequence") continue;
    const create = createOf.get(table);
    if (!create) {
      throw new DumpError(
        "bad_value",
        "table has no CREATE statement: " + table,
        table,
      );
    }
    out.push(create + ";");
    out.push(...insertStatements(db, table));
  }
  if (tables.includes("sqlite_sequence")) {
    out.push("DELETE FROM sqlite_sequence;");
    out.push(...insertStatements(db, "sqlite_sequence"));
  }
  for (const object of objects) {
    if (object.type !== "table") out.push(object.sql + ";");
  }
  return out.join("\n") + "\n";
}
