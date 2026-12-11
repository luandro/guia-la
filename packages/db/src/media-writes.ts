// Editor media writes (07-6b). A registration is ONE batch: the media insert
// with RETURNING, its audit row (only when the insert changed a row, and
// carrying this batch's write token), and the statement that fails when the
// row exists without that audit row. storage_key is metadata only: no upload,
// presign or R2 exists until 07-7. The (destination_id, place_id) composite
// foreign key keeps a media row in its place's destination even if code is
// wrong; the route checks the place first, so a foreign id is a plain 404.
import { isBlank } from "@guia-la/core";
import { and, eq, sql } from "drizzle-orm";

import { errorText, str } from "./d1";
import type { Orm } from "./d1";
import { assertAudited, auditActor, instantOf } from "./place-audit";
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

/** Non-empty once every Unicode whitespace is trimmed (the API's rule, stricter than the column CHECK's). */
function nonBlank(value: unknown, what: string): string {
  if (typeof value !== "string" || isBlank(value)) {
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

/**
 * The storage key shape (07-6b round 1, round 2): a lowercase relative key,
 * never a URL, never a path that climbs out, collapses a segment, ends in a
 * slash or holds a "." segment. The contract checks the same rule on the
 * wire; this is the data layer's own gate.
 */
const STORAGE_KEY = /^[a-z0-9][a-z0-9._/-]{0,254}$/;
function storageKeyOf(value: unknown): string {
  const key = str(value, "storageKey", 255);
  if (
    !STORAGE_KEY.test(key) ||
    key.includes("..") ||
    key.includes("//") ||
    key.endsWith("/") ||
    key.split("/").includes(".")
  ) {
    throw bad("storageKey");
  }
  return key;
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
    storageKey: storageKeyOf(input.storageKey),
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
            .select(
              sql`
              SELECT ${id}, ${s.places.destinationId}, ${s.places.id},
                     ${values.storageKey}, ${values.attribution},
                     ${values.rightsNote}, ${JSON.stringify(values.alt)},
                     ${values.source}, ${values.sourceUrl},
                     ${values.checkedAt.getTime()}, ${values.license}, 'draft'
                FROM ${s.places}
               WHERE ${s.places.destinationId} = ${owner}
                 AND ${s.places.id} = ${values.placeId}
            `,
            )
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
        const text = errorText(error);
        // The place is not one of this destination's: the composite key.
        if (/FOREIGN KEY constraint failed/i.test(text)) {
          return { ok: false, reason: "unknown_place" };
        }
        // The URL passed the contract but not the column's own CHECK.
        if (/CHECK constraint failed: \w*source_url/i.test(text)) {
          return { ok: false, reason: "invalid_source_url" };
        }
        throw error;
      }
      const [rows, audit] = written;
      const row = rows[0];
      // The insert selects from the place: an absent or foreign one writes
      // no row at all, without waiting for the foreign key to refuse it.
      if (row === undefined) return { ok: false, reason: "unknown_place" };
      assertAudited(audit);
      return { ok: true, row };
    },
  };
}
