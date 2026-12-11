// The audit row of an editor write (07-6a, 07-6b). It is the second statement
// of the write's batch and cannot exist without the first: it is selected from
// the row at its NEW version and only when the statement before it changed one
// row. The row holds no editor identity until the owner approves storing one
// (approval-list item 13): a fixed marker, the principal's role, the route
// pattern, the instant, and versions and column names, never content text and
// never a value of the row (07-6a round 2). The third statement of the batch
// fails when the first changed a row and the second wrote none.
import { and, eq, sql } from "drizzle-orm";

import { str } from "./d1";
import type { Orm } from "./d1";
import type { WriteActor } from "./repository";
import * as s from "./schema";

/** What the `editor` column keeps of the editor for now. */
const EDITOR = "redacted";
/**
 * The provenance columns cannot be NULL, and the audit row copies nothing of
 * the place (round 2): `source` holds the marker as well, and `source_url`,
 * which must look like a URL (0000's CHECK), holds it under a reserved top
 * level domain that can never resolve (RFC 2606). `checked_at` takes the
 * write's own instant, never the place's.
 */
const SOURCE = "redacted";
const SOURCE_URL = "https://redacted.invalid";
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

/** The action a write audits; content_audit's CHECK stores exactly these. */
export type WriteAction =
  "create" | "update" | "publish" | "unpublish" | "delete";

/**
 * The resolved actor of a write: all the audit row is given about who, where
 * and when. The grant id is validated here too, though only the place's
 * created_by stores it, so a malformed actor can never reach a query.
 */
export function auditActor(actor: WriteActor): WriteAudit {
  if (actor.role !== "editor" && actor.role !== "admin") {
    throw new RangeError("invalid role");
  }
  str(actor.actorId, "actorId");
  return {
    role: actor.role,
    route: str(actor.route, "route"),
    at: instantOf(actor.at, "at"),
  };
}

/** A Date after the epoch: the column stores a positive integer of milliseconds. */
export function instantOf(value: unknown, what: string): number {
  if (
    !(value instanceof Date) ||
    !Number.isSafeInteger(value.getTime()) ||
    value.getTime() <= 0
  ) {
    throw new RangeError("invalid " + what);
  }
  return value.getTime();
}

/**
 * The audit insert that follows a place mutation in the same batch. It copies
 * no value of the place (round 2): the provenance columns hold the marker and
 * the write's instant. `changes() = 1` is what the mutation before it reports;
 * the version is the defense that holds even where `changes()` could be
 * stale: a row the mutation did not touch is not at its new version.
 *
 * `token` is the batch's own write token, the one the mutation just stored on
 * the place (round 3): the guard below knows the batch by it, not by a version
 * some other row may already name.
 *
 * The builder writes the insert with every column of content_audit named, in
 * the schema's order; the select below yields its values in that same order,
 * so the table's physical column order (0002 appended actor_role and
 * write_token) never matters.
 */
export function placeAudit(
  o: Orm,
  owner: string,
  id: string,
  version: number,
  action: WriteAction,
  who: WriteAudit,
  before: string | null,
  after: string,
  token: string,
) {
  return o.insert(s.contentAudit).select(sql`
    SELECT ${sql`null`}, ${s.places.destinationId}, ${SOURCE}, ${SOURCE_URL}, ${
      who.at
    }, ${EDITOR}, ${who.role}, ${ENTITY}, ${s.places.id}, ${action}, ${
      who.at
    }, ${who.route}, ${before}, ${after}, ${token}
      FROM ${s.places}
     WHERE ${s.places.destinationId} = ${owner}
       AND ${s.places.id} = ${id}
       AND ${s.places.version} = ${version}
       AND changes() = 1
  `);
}

/**
 * The last statement of a write's batch (07-6a rounds 2 and 3). The audit
 * insert can succeed as SQL and write no row, and the check after the batch
 * could then only report a write that has already committed. So the batch
 * itself refuses to end there: where the place carries this batch's write
 * token and no audit row carries it, this statement reads JSON out of text
 * that is not JSON and fails, and D1 rolls the whole batch back. It is a
 * SELECT on purpose: an INSERT that writes nothing is swallowed by the same
 * BEFORE INSERT trigger that can swallow the audit row, and nothing swallows
 * this.
 *
 * The token, not the version, names the batch (round 3). A version alone is
 * ambiguous in both directions: a non-auditing writer (an importer) can
 * advance the place to the version this write expected to make, and a
 * historical audit row can already name it. The mutation stores the token on
 * the place, the audit insert stores it in its row, and the guard asks only
 * whether THIS token is audited.
 *
 * A write that changed nothing (a stale version, an identical patch) leaves
 * the place's token as it was and never reaches the error.
 */
export function placeAuditGuard(
  o: Orm,
  owner: string,
  id: string,
  version: number,
  token: string,
) {
  const audit = s.contentAudit;
  return o
    .select({
      refused: sql`json_extract('a place write carried no audit row', '$')`,
    })
    .from(s.places)
    .where(
      and(
        eq(s.places.destinationId, owner),
        eq(s.places.id, id),
        eq(s.places.version, version),
        eq(s.places.writeToken, token),
        sql`NOT EXISTS (
              SELECT 1 FROM ${audit}
               WHERE ${audit.writeToken} = ${token}
                 AND ${audit.destinationId} = ${owner}
                 AND ${audit.entityType} = ${ENTITY}
                 AND ${audit.entityId} = ${id}
            )`,
      ),
    );
}

/**
 * A committed write must carry its audit row. The batch is atomic and its
 * last statement fails when a changed place has none, so this can only fail
 * when the engine misreports the mutation; it is thrown on (a clean 500),
 * never answered as a success. It is the second line of defence.
 */
export function assertAudited(audit: StatementReport): void {
  if (audit?.meta?.changes !== 1) {
    throw new Error("a committed place write carried no audit row");
  }
}
