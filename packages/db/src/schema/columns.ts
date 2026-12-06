import { sql } from "drizzle-orm";
import { check, integer, text } from "drizzle-orm/sqlite-core";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

// Localized text (D-14) is ONE JSON column per field, keyed by locale, with a
// machine_translated flag per value. It mirrors how @guia-la/core models it
// (Place.content: Partial<Record<Locale, ContentEntry>>), so the API's
// per-field fallback (resolveContent) reads one row and needs no join. Per-
// locale rows would add a join and a second tenant key for no gain at this
// size. The DB checks only json_valid; zod (validators.ts) checks the shape.

/** UTC instant as epoch milliseconds. Wall-clock schedule times are text. */
export const instant = (name: string) =>
  integer(name, { mode: "timestamp_ms" });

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
  "source" | "sourceUrl" | "license" | "status",
  SQLiteColumn
>;

/** Table-level CHECKs for the provenance columns above. */
export const provenanceChecks = (t: ProvenanceColumns, prefix: string) => [
  check(
    `${prefix}_provenance_nonempty`,
    sql`length(trim(${t.source})) > 0 AND length(trim(${t.sourceUrl})) > 0 AND length(trim(${t.license})) > 0`,
  ),
  check(`${prefix}_status`, sql`${t.status} IN ('draft', 'published')`),
];
