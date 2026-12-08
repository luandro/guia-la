import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { check, integer, text } from "drizzle-orm/sqlite-core";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

// Localized text (D-14) is ONE JSON column per field, keyed by locale, with a
// machine_translated flag per value. It mirrors how @guia-la/core models it
// (Place.content: Partial<Record<Locale, ContentEntry>>), so the API's
// per-field fallback (resolveContent) reads one row and needs no join. Per-
// locale rows would add a join and a second tenant key for no gain at this
// size. The DB checks the JSON type (an object); zod (validators.ts) checks
// the per-locale shape and that a published place has default-locale text.

/** UTC instant as epoch milliseconds. Wall-clock schedule times are text. */
export const instant = (name: string) =>
  integer(name, { mode: "timestamp_ms" });

/** json_valid first, so json_type never sees malformed text. */
export const isJsonObject = (c: SQLiteColumn): SQL =>
  sql`json_valid(${c}) AND json_type(${c}) = 'object'`;

/** json_valid first, so json_type never sees malformed text. */
export const isJsonArray = (c: SQLiteColumn): SQL =>
  sql`json_valid(${c}) AND json_type(${c}) = 'array'`;

/** Local calendar date YYYY-MM-DD; date() rejects 2026-02-30. Text so it compares lexically. */
export const isLocalDate = (c: SQLiteColumn): SQL =>
  sql`typeof(${c}) = 'text' AND ${c} GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND date(${c}) IS ${c}`;

/** A stored instant is a positive integer; 'unknown', 0 and 1.5 are not. */
export const isInstant = (c: SQLiteColumn): SQL =>
  sql`typeof(${c}) = 'integer' AND ${c} > 0`;

/**
 * http(s) scheme (case-insensitive) whose authority holds a non-empty host
 * (after optional userinfo@): either a plain host not starting with one of
 * : / ? # [ ] @ . - (IDN and percent-encoded hosts pass), or a bracketed IPv6
 * literal (hex digits, ":" and "."; non-empty) followed by nothing or ":port".
 * The host may hold no whitespace or control character; userinfo may hold
 * spaces (z.url() accepts them) but no other control, and trailing spaces are
 * ignored. Known limit: percent-encoded oddities such as "https://%20" pass;
 * the API validates with z.url().
 */
export const isHttpUrl = (c: SQLiteColumn): SQL => {
  // Trailing spaces are harmless (z.url() accepts them); drop them from the
  // WHOLE url first, so a space before "/", "?" or "#" still lands inside the
  // authority below and is rejected as a host space.
  const url = sql`rtrim(lower(${c}), ' ')`;
  // Authority = text after "//" up to the first "/", "?" or "#".
  const rest = sql`substr(${url}, instr(${url}, '//') + 2)`;
  const flat = sql`replace(replace(${rest}, '?', '/'), '#', '/')`;
  const authority = sql`substr(${flat}, 1, instr(${flat} || '/', '/') - 1)`;
  // Drop optional userinfo (up to the first "@"); the rest is host[:port].
  const hostPort = sql`substr(${authority}, instr(${authority}, '@') + 1)`;
  // Bracketed host: inner text between "[" and the first "]", then the tail.
  const close = sql`instr(${hostPort}, ']')`;
  const inner = sql`substr(${hostPort}, 2, ${close} - 2)`;
  const tail = sql`substr(${hostPort}, ${close} + 1)`;
  const bracketed = sql`(${hostPort} GLOB '[[]*' AND ${close} > 2 AND ${inner} NOT GLOB '*[^0-9a-f:.]*' AND (${tail} = '' OR (${tail} GLOB ':*' AND ${tail} NOT GLOB ':*[^0-9]*')))`;
  // Space, tab, CR, LF and every other character below 0x21, plus DEL.
  const control = sql`'*[' || char(1) || '-' || char(32) || char(127) || ']*'`;
  // Same without space: userinfo may hold spaces, as z.url() accepts them.
  const controlNoSpace = sql`'*[' || char(1) || '-' || char(31) || char(127) || ']*'`;
  return sql`((${url} GLOB 'http://*' OR ${url} GLOB 'https://*') AND (${hostPort} GLOB '[^]:/?#[@.-]*' OR ${bracketed}) AND ${hostPort} NOT GLOB '*@*' AND ${authority} NOT GLOB ${controlNoSpace} AND ${hostPort} NOT GLOB ${control})`;
};

/** Required provenance (spec requirement 1): the database rejects a row without it. */
export const provenance = () => ({
  source: text("source").notNull(),
  sourceUrl: text("source_url").notNull(),
  checkedAt: instant("checked_at").notNull(),
  license: text("license").notNull(),
  status: text("status", { enum: ["draft", "published"] })
    .notNull()
    .default("draft"),
});

type ProvenanceColumns = Record<
  "source" | "sourceUrl" | "checkedAt" | "license" | "status",
  SQLiteColumn
>;

/** Table-level CHECKs for the provenance columns above. */
export const provenanceChecks = (t: ProvenanceColumns, prefix: string) => [
  check(
    `${prefix}_provenance_nonempty`,
    sql`length(trim(${t.source})) > 0 AND length(trim(${t.license})) > 0`,
  ),
  check(`${prefix}_source_url`, isHttpUrl(t.sourceUrl)),
  check(`${prefix}_checked_at`, isInstant(t.checkedAt)),
  check(`${prefix}_status`, sql`${t.status} IN ('draft', 'published')`),
];
