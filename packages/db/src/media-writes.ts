// Editor media writes (07-6b). A registration is ONE batch: the media insert
// with RETURNING, its audit row (only when the insert changed a row, and
// carrying this batch's write token), and the statement that fails when the
// row exists without that audit row. storage_key is metadata only: no upload,
// presign or R2 exists until 07-7. The (destination_id, place_id) composite
// foreign key keeps a media row in its place's destination even if code is
// wrong; the route checks the place first, so a foreign id is a plain 404.
import { and, eq, sql } from "drizzle-orm";

import { errorText, str } from "./d1";
import type { Orm } from "./d1";
import { assertAudited, auditActor } from "./place-audit";
import type { StatementReport } from "./place-audit";
import type {
  MediaCreateInput,
  MediaWriteResult,
  Row,
  WriteActor,
} from "./repository";
import * as s from "./schema";
import { localizedTextSchema } from "./validators";

type MediaRow = Row<typeof s.media>;

const bad = (what: string) => new RangeError("invalid " + what);

/** Non-empty once SQLite's trim() (spaces only) is applied: the column CHECK's own rule. */
function nonBlank(value: unknown, what: string): string {
  if (typeof value !== "string" || value.replace(/^ +| +$/g, "") === "") {
    throw bad(what);
  }
  return value;
}

/** http(s) plus at least one character: the source_url CHECK's own rule. */
function httpUrl(value: unknown, what: string): string {
  if (typeof value !== "string" || !/^(?:http|https):\/\/.+$/s.test(value)) {
    throw bad(what);
  }
  return value;
}

/** A Date after the epoch: the column stores a positive integer of milliseconds. */
function instantOf(value: unknown, what: string): number {
  if (
    !(value instanceof Date) ||
    !Number.isSafeInteger(value.getTime()) ||
    value.getTime() <= 0
  ) {
    throw bad(what);
  }
  return value.getTime();
}

/** The per-locale shape the column's CHECK cannot judge (validators.ts). */
function altOf(value: unknown): MediaRow["alt"] {
  const parsed = localizedTextSchema.safeParse(value);
  if (!parsed.success) throw bad("alt");
  return parsed.data;
}

/** The columns an editor may register, in table order, checked before any query. */
const WRITABLE = [
  "placeId",
  "storageKey",
  "attribution",
  "rightsNote",
  "alt",
  "source",
  "sourceUrl",
  "checkedAt",
  "license",
] as const;

/** One checked input: an unknown key is refused like a bad value. */
function inputOf(input: MediaCreateInput) {
  if (input === null || typeof input !== "object") throw bad("input");
  for (const key of Object.keys(input)) {
    if (!(WRITABLE as readonly string[]).includes(key)) {
      throw new RangeError("unknown input field");
    }
  }
  return {
    placeId: str(input.placeId, "placeId"),
    storageKey: str(input.storageKey, "storageKey", 1000),
    attribution: nonBlank(input.attribution, "attribution"),
    rightsNote: nonBlank(input.rightsNote, "rightsNote"),
    alt: altOf(input.alt),
    source: nonBlank(input.source, "source"),
    sourceUrl: httpUrl(input.sourceUrl, "sourceUrl"),
    checkedAt: new Date(instantOf(input.checkedAt, "checkedAt")),
    license: nonBlank(input.license, "license"),
  };
}

/** The media writes of one destination. */
export function mediaWrites(o: Orm, owner: string) {
  return {
    async create(
      input: MediaCreateInput,
      actor: WriteActor,
    ): Promise<MediaWriteResult> {
      const values = inputOf(input);
      const who = auditActor(actor);
      const id = crypto.randomUUID();
      const token = crypto.randomUUID();
      let written: [MediaRow[], StatementReport, unknown];
      try {
        written = (await o.batch([
          o
            .insert(s.media)
            .values({
              id,
              destinationId: owner,
              ...values,
              // 07-7 publishes media; until then every registration is a draft.
              status: "draft",
            })
            .returning(),
          o.insert(s.contentAudit).select(sql`
            SELECT ${sql`null`}, ${s.media.destinationId}, 'redacted', 'https://redacted.invalid', ${
              who.at
            }, 'redacted', ${who.role}, 'media', ${s.media.id}, 'create', ${
              who.at
            }, ${who.route}, null, '{"status":"draft"}', ${token}
              FROM ${s.media}
             WHERE ${s.media.destinationId} = ${owner}
               AND ${s.media.id} = ${id}
               AND changes() = 1
          `),
          o
            .select({
              refused: sql`json_extract('a media write carried no audit row', '$')`,
            })
            .from(s.media)
            .where(
              and(
                eq(s.media.destinationId, owner),
                eq(s.media.id, id),
                sql`NOT EXISTS (
                      SELECT 1 FROM ${s.contentAudit}
                       WHERE ${s.contentAudit.writeToken} = ${token}
                         AND ${s.contentAudit.destinationId} = ${owner}
                         AND ${s.contentAudit.entityType} = 'media'
                         AND ${s.contentAudit.entityId} = ${id}
                    )`,
              ),
            ),
        ] as never)) as never;
      } catch (error) {
        // The place is not one of this destination's: the composite key.
        if (/FOREIGN KEY constraint failed/i.test(errorText(error))) {
          return { ok: false, reason: "unknown_place" };
        }
        throw error;
      }
      const [rows, audit] = written;
      const row = rows[0];
      if (row === undefined) throw new Error("a media create returned no row");
      assertAudited(audit);
      return { ok: true, row };
    },
  };
}
