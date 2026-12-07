// The audit row of a place write (07-6a). It is the second statement of the
// write's batch and cannot exist without the first: it is selected from the
// place at its NEW version and only when the statement before it changed one
// row. The row holds no editor identity until the owner approves storing one
// (approval-list item 13): a fixed marker, the principal's role, the route
// pattern, the instant, and versions and column names, never content text.
import { sql } from "drizzle-orm";

import type { Orm } from "./d1";
import * as s from "./schema";

/** What the `editor` column keeps of the editor for now. */
const EDITOR = "redacted";
/** What a place write audits. */
const ENTITY = "place";

/** The resolved actor of a write: all the audit row is given about who, where and when. */
export interface WriteAudit {
  role: "editor" | "admin";
  /** The route pattern, never the requested path. */
  route: string;
  /** Epoch milliseconds, from the injected clock. */
  at: number;
}

/** What one statement of a batch reports back. */
export interface StatementReport {
  meta: { changes: number };
}

/**
 * The audit insert that follows a place mutation in the same batch. Its
 * provenance is the place's own, as the mutation left it. `changes() = 1` is
 * what the mutation before it reports; the version is the defense that holds
 * even where `changes()` could be stale: a row the mutation did not touch is
 * not at its new version.
 *
 * The builder writes the insert with every column of content_audit named, in
 * the schema's order; the select below yields its values in that same order,
 * so the table's physical column order (0002 appended actor_role) never
 * matters.
 */
export function placeAudit(
  o: Orm,
  owner: string,
  id: string,
  version: number,
  action: "create" | "update",
  who: WriteAudit,
  before: string | null,
  after: string,
) {
  return o.insert(s.contentAudit).select(sql`
    SELECT ${sql`null`}, ${s.places.destinationId}, ${
      s.places.source
    }, ${s.places.sourceUrl}, ${s.places.checkedAt}, ${EDITOR}, ${who.role}, ${
      ENTITY
    }, ${s.places.id}, ${action}, ${who.at}, ${who.route}, ${before}, ${after}
      FROM ${s.places}
     WHERE ${s.places.destinationId} = ${owner}
       AND ${s.places.id} = ${id}
       AND ${s.places.version} = ${version}
       AND changes() = 1
  `);
}

/**
 * A committed write must carry its audit row. The batch is atomic, so this
 * can only fail when the engine misreports the mutation; it is thrown on (a
 * clean 500), never answered as a success.
 */
export function assertAudited(audit: StatementReport): void {
  if (audit?.meta?.changes !== 1) {
    throw new Error("a committed place write carried no audit row");
  }
}
