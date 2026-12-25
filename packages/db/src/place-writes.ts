// Editor place writes (07-6a). Each write is ONE batch: the mutation with
// RETURNING, then its audit row, then the statement that fails when the first
// changed a row and the second wrote none (round 2). Nothing is written in two
// steps, so a place cannot commit without its audit row and an audit row
// cannot exist without its write. destination_id, id, status and version are
// never input: the destination is the repository's own, the id and the first
// version are made here, and every later version comes from the row.
import { isBlank, reviewedFieldsSchema, UI_LOCALES } from "@guia-la/core";
import type { Locale, ReviewedFields } from "@guia-la/core";
import { and, eq, exists, inArray, or, sql } from "drizzle-orm";

import { errorText, int, str } from "./d1";
import type { Orm } from "./d1";
import {
  assertAudited,
  auditActor,
  instantOf,
  placeAudit,
  placeAuditGuard,
} from "./place-audit";
import type { StatementReport } from "./place-audit";
import type {
  PlaceCreateInput,
  PlacePatch,
  PlaceWriteFailure,
  PlaceWriteResult,
  Row,
  WriteActor,
} from "./repository";
import * as s from "./schema";
import { placeContentSchema } from "./validators";

type PlaceRow = Row<typeof s.places>;

/**
 * The columns an editor may write, in table order. It is also the order the
 * changed names come in.
 */
const WRITABLE = [
  ["slug", s.places.slug],
  ["categoryId", s.places.categoryId],
  ["lat", s.places.lat],
  ["lng", s.places.lng],
  ["content", s.places.content],
  ["source", s.places.source],
  ["sourceUrl", s.places.sourceUrl],
  ["checkedAt", s.places.checkedAt],
  ["license", s.places.license],
] as const;
type Field = (typeof WRITABLE)[number][0];
/** The nine writable values of a row. */
type Values = { [K in Field]: PlaceCreateInput[K] };

/** Every column an editor may write, by column name: what a create sets. */
const ALL: readonly string[] = Object.freeze(
  WRITABLE.map(([, column]) => column.name),
);

const bad = (what: string) => new RangeError("invalid " + what);

/** A bounded id: the same rule the read side applies. */
const idOf = (value: unknown) => str(value, "id");

/** Text that isBlank does not call blank (the API's rule, stricter than the column CHECK's). */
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

/** A finite number inside its range, as the lat/lng CHECK judges it. */
function coordinate(value: unknown, what: string, limit: number): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    Math.abs(value) > limit
  ) {
    throw bad(what);
  }
  return value;
}

/** A Date after the epoch: the column stores a positive integer of milliseconds. */

/** The per-locale shape the column's CHECK cannot judge (validators.ts). */
function contentOf(value: unknown): PlaceRow["content"] {
  const parsed = placeContentSchema.safeParse(value);
  if (!parsed.success) throw bad("content");
  // A partial record spells the absent locales out; the row keeps only the present ones.
  return Object.fromEntries(
    Object.entries(parsed.data).filter(([, entry]) => entry !== undefined),
  );
}

/** One writable value, checked before any query as the database would store it. */
function checked(field: Field, value: unknown): unknown {
  switch (field) {
    case "slug":
      return str(value, "slug", 200);
    case "categoryId":
      return str(value, "categoryId", 200);
    case "lat":
      return coordinate(value, "lat", 90);
    case "lng":
      return coordinate(value, "lng", 180);
    case "content":
      return contentOf(value);
    case "source":
    case "license":
      return nonBlank(value, field);
    case "sourceUrl":
      return httpUrl(value, field);
    case "checkedAt":
      return new Date(instantOf(value, field));
  }
}

/**
 * The writable fields of a create input or a patch. Anything else in the
 * object (destination_id, created_by, id, status, version, a typo) is refused
 * before any query: a place never changes owner, identity or state here.
 */
function fieldsOf(value: object, what: "input" | "patch"): Partial<Values> {
  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(value)) {
    const field = WRITABLE.find(([name]) => name === key);
    if (field === undefined) throw new RangeError(`unknown ${what} field`);
    out[key] = checked(field[0], raw);
  }
  return out as Partial<Values>;
}

function inputOf(input: PlaceCreateInput): Values {
  const fields = fieldsOf(input, "input");
  const full: Record<string, unknown> = {};
  for (const [key] of WRITABLE) {
    if (!Object.hasOwn(fields, key))
      throw new RangeError("missing input field");
    full[key] = fields[key];
  }
  return full as Values;
}

function patchOf(patch: PlacePatch): Partial<Values> {
  return fieldsOf(patch, "patch");
}

/** Merge complete locale entries, then apply reviews to the selected fields. */
function contentAfter(
  before: PlaceRow["content"],
  patch: PlaceRow["content"] | undefined,
  reviewed: ReadonlySet<string>,
  reviewedFields: ReviewedFields,
): PlaceRow["content"] {
  const out = { ...before, ...patch };
  for (const locale of UI_LOCALES) {
    const entry = out[locale];
    if (entry === undefined) continue;
    const fields = reviewedFields[locale];
    const wholeLocale = reviewed.has(locale);
    if (!wholeLocale && fields === undefined) continue;

    // Unchanged text retains its stored flag; replacement text uses its new flag.
    const previous = before[locale];
    const flagFor = (field: "name" | "summary") =>
      fieldFlag(previous?.[field] === entry[field] ? previous : entry, field);
    const name = !wholeLocale && !fields?.includes("name") && flagFor("name");
    const summary =
      !wholeLocale && !fields?.includes("summary") && flagFor("summary");

    if (
      name === fieldFlag(entry, "name") &&
      summary === fieldFlag(entry, "summary")
    ) {
      continue;
    }
    out[locale] = {
      name: entry.name,
      summary: entry.summary,
      machineTranslated: name || summary,
      ...(name !== summary
        ? { machineTranslatedFields: { name, summary } }
        : {}),
    };
  }
  return out;
}

function fieldFlag(
  entry: PlaceRow["content"][Locale],
  field: "name" | "summary",
) {
  return (
    entry?.machineTranslatedFields?.[field] ?? entry?.machineTranslated ?? false
  );
}

/**
 * The reviewed locales: each one once, all of them supported, and none sent
 * machine translated (a locale cannot be both claimed as reviewed and marked
 * as a translation).
 */
function reviewedOf(
  reviewed: readonly string[],
  patch: PlaceRow["content"] | undefined,
): Set<string> {
  if (!Array.isArray(reviewed)) throw bad("reviewed");
  const out = new Set<string>();
  for (const locale of reviewed) {
    if (
      typeof locale !== "string" ||
      !(UI_LOCALES as readonly string[]).includes(locale) ||
      out.has(locale) ||
      patch?.[locale as keyof typeof patch]?.machineTranslated === true
    ) {
      throw bad("reviewed");
    }
    out.add(locale);
  }
  return out;
}

/** The locale codes whose entry changed, compared before and after the merge. */
function changedLocales(
  before: PlaceRow["content"],
  after: PlaceRow["content"],
): string[] {
  const codes = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...codes]
    .filter((code) => {
      const a = before[code as Locale];
      const b = after[code as Locale];
      return (
        a?.name !== b?.name ||
        a?.summary !== b?.summary ||
        fieldFlag(a, "name") !== fieldFlag(b, "name") ||
        fieldFlag(a, "summary") !== fieldFlag(b, "summary")
      );
    })
    .sort();
}

/**
 * A status transition (07-6b, round 1): the same audited batch as an update,
 * with the version, the expected source status and the actor's ownership all
 * in the WHERE. An editor may change only a place they created (created_by is
 * their editor_roles.id; a NULL owner is nobody's), an admin any.
 *
 * Zero rows are classified from one destination-scoped read: a missing row is
 * not_found, a non-owner not_owner, another version stale, and the requested
 * state at the current version a no-op (the row as it is, no version bump, no
 * audit row, no guard row). Only a row in neither state is wrong_status.
 */
async function transition(
  o: Orm,
  owner: string,
  find: (id: string) => Promise<PlaceRow | null>,
  action: "publish" | "unpublish",
  id: string,
  expectedVersion: number,
  actor: WriteActor,
): Promise<PlaceWriteResult> {
  const placeId = idOf(id);
  const version = int(
    expectedVersion,
    "expectedVersion",
    1,
    Number.MAX_SAFE_INTEGER,
  );
  const who = auditActor(actor);
  const from = action === "publish" ? "draft" : "published";
  const to = action === "publish" ? "published" : "draft";
  const mine =
    actor.role === "admin" ? undefined : eq(s.places.createdBy, actor.actorId);
  const token = crypto.randomUUID();
  let written: Written;
  try {
    written = await runBatch(o, [
      o
        .update(s.places)
        .set({
          status: to,
          version: sql`${s.places.version} + 1`,
          writeToken: token,
        })
        .where(
          and(
            eq(s.places.destinationId, owner),
            eq(s.places.id, placeId),
            eq(s.places.version, version),
            eq(s.places.status, from),
            mine,
          ),
        )
        .returning(),
      placeAudit(
        o,
        owner,
        placeId,
        version + 1,
        action,
        who,
        JSON.stringify({ version, status: from }),
        JSON.stringify({
          version: version + 1,
          status: to,
          changed: ["status"],
        }),
        token,
      ),
      placeAuditGuard(o, owner, placeId, version + 1, token),
    ]);
  } catch (error) {
    return refused(error);
  }
  const [rows, audit] = written;
  const row = rows[0];
  if (row !== undefined) {
    assertAudited(audit);
    return { ok: true, row, changed: ["status"] };
  }
  const current = await find(placeId);
  if (current === null) return { ok: false, reason: "not_found" };
  if (actor.role !== "admin" && current.createdBy !== actor.actorId) {
    return { ok: false, reason: "not_owner" };
  }
  if (current.version !== version) return { ok: false, reason: "stale" };
  if (current.status === to) return { ok: true, row: current, changed: [] };
  return { ok: false, reason: "wrong_status" };
}

/** The writable values of a stored row. */
function valuesOf(row: PlaceRow): Values {
  return {
    slug: row.slug,
    categoryId: row.categoryId,
    lat: row.lat,
    lng: row.lng,
    content: row.content,
    source: row.source,
    sourceUrl: row.sourceUrl,
    checkedAt: row.checkedAt,
    license: row.license,
  };
}

/**
 * Whether two values of one column are the same, as the UPDATE's own
 * comparison sees it: text and numbers exactly, instants by their
 * milliseconds, and content by its JSON (whitespace ignored, key order kept).
 */
function same(field: Field, before: unknown, after: unknown): boolean {
  if (field === "checkedAt") {
    return (before as Date).getTime() === (after as Date).getTime();
  }
  if (field === "content") {
    return JSON.stringify(before) === JSON.stringify(after);
  }
  return before === after;
}

/** The row differs in at least one written column. */
function differsFrom(next: Values) {
  return or(
    ...WRITABLE.map(([key, column]) => {
      const value = column.mapToDriverValue(next[key]);
      return column === s.places.content
        ? sql`json(${column}) IS NOT json(${value})`
        : sql`${column} IS NOT ${value}`;
    }),
  );
}

/**
 * Why the database refused a write, when it is a refusal a caller can act
 * on: a UNIQUE index (the slug is taken in this destination), a FOREIGN KEY
 * (the category belongs to another destination), or the source_url CHECK
 * (the contract took the URL but the column's own rule did not). Anything
 * else is a fault and is thrown on.
 */
function refused(error: unknown): { ok: false; reason: PlaceWriteFailure } {
  const text = errorText(error);
  if (/UNIQUE constraint failed/i.test(text)) {
    return { ok: false, reason: "slug_taken" };
  }
  if (/FOREIGN KEY constraint failed/i.test(text)) {
    return { ok: false, reason: "unknown_category" };
  }
  if (/CHECK constraint failed: \w*source_url/i.test(text)) {
    return { ok: false, reason: "invalid_source_url" };
  }
  throw error;
}

/**
 * What the write's batch reports: the RETURNING rows, the audit statement and
 * the guard, which reports nothing that is read.
 */
type Written = [PlaceRow[], StatementReport, unknown];
async function runBatch(o: Orm, statements: unknown[]): Promise<Written> {
  return (await o.batch(statements as never)) as never;
}

/**
 * The place writes of one destination. `find` is the destination-scoped read
 * the merge and the changed names are built from, so it must answer the very
 * version the request expects; the version inside the UPDATE, not that read,
 * decides whether a write may land.
 */
export function placeWrites(
  o: Orm,
  owner: string,
  find: (id: string) => Promise<PlaceRow | null>,
) {
  return {
    async create(
      input: PlaceCreateInput,
      actor: WriteActor,
    ): Promise<PlaceWriteResult> {
      const values = inputOf(input);
      const who = auditActor(actor);
      const id = crypto.randomUUID();
      // The batch's own name (round 3): the place and its audit row carry it,
      // and the guard reads only it.
      const token = crypto.randomUUID();
      let written: Written;
      try {
        written = await runBatch(o, [
          o
            .insert(s.places)
            .values({
              id,
              destinationId: owner,
              ...values,
              status: "draft",
              version: 1,
              // The grant that made the write (07-6b): pseudonymous, and
              // linkable to the email in editor_roles. The audit row's editor
              // holds the same id (owner approval: PR #75), never the email.
              createdBy: str(actor.actorId, "actorId"),
              writeToken: token,
            })
            .returning(),
          placeAudit(
            o,
            owner,
            id,
            1,
            "create",
            who,
            null,
            JSON.stringify({ version: 1 }),
            token,
          ),
          placeAuditGuard(o, owner, id, 1, token),
        ]);
      } catch (error) {
        return refused(error);
      }
      const [rows, audit] = written;
      const row = rows[0];
      if (row === undefined) throw new Error("a place create returned no row");
      assertAudited(audit);
      return { ok: true, row, changed: ALL };
    },

    async update(
      id: string,
      expectedVersion: number,
      patch: PlacePatch,
      actor: WriteActor,
      reviewed: readonly string[] = [],
      reviewedFields?: ReviewedFields,
    ): Promise<PlaceWriteResult> {
      const placeId = idOf(id);
      const version = int(
        expectedVersion,
        "expectedVersion",
        1,
        Number.MAX_SAFE_INTEGER,
      );
      const fields = patchOf(patch);
      const review = reviewedOf(reviewed, fields.content);
      const fieldReview = reviewedFieldsSchema
        .optional()
        .safeParse(reviewedFields);
      if (!fieldReview.success) throw bad("reviewed_fields");
      const reviewFields = fieldReview.data ?? {};
      const reviewedLocales = [...review, ...Object.keys(reviewFields)];
      if (Object.keys(fields).length === 0 && reviewedLocales.length === 0) {
        throw new RangeError("a patch sets no field");
      }
      const who = auditActor(actor);
      // The row as it is: the patch is merged onto it and the changed names
      // are read off it. The merge must be built from the very version the
      // request expects (round 2): a row that already moved on would carry a
      // stale merge, so it is stale here, before anything is written. If it
      // moves after this read, the UPDATE below matches nothing.
      const before = await find(placeId);
      if (before === null) return { ok: false, reason: "not_found" };
      if (before.version !== version) return { ok: false, reason: "stale" };
      // A reviewed locale is one this write can see: stored or sent. Anything
      // else would be a silent no-op while the audit claims a review (07-6b
      // round 3); the route answers 400 before it gets here.
      for (const locale of reviewedLocales) {
        if (
          before.content[locale as Locale] === undefined &&
          fields.content?.[locale as Locale] === undefined
        ) {
          throw bad("reviewed");
        }
      }
      const next: Values = {
        ...valuesOf(before),
        ...fields,
        content: contentAfter(
          before.content,
          fields.content,
          review,
          reviewFields,
        ),
      };
      const content = placeContentSchema.safeParse(next.content);
      const eligibleLocales = content.success
        ? UI_LOCALES.filter((locale) => {
            const entry = content.data[locale];
            return (
              entry !== undefined &&
              !entry.machineTranslated &&
              !isBlank(entry.name) &&
              !isBlank(entry.summary)
            );
          })
        : [];
      const hasProvenance =
        !isBlank(next.source) &&
        !isBlank(next.license) &&
        next.checkedAt.getTime() <= who.at;
      // The version pins the merged values. The UPDATE itself checks the
      // live status and destination locale, which need not come from that read.
      const eligible = or(
        eq(s.places.status, "draft"),
        and(
          sql`${hasProvenance ? 1 : 0}`,
          exists(
            o
              .select({ id: s.destinations.id })
              .from(s.destinations)
              .where(
                and(
                  eq(s.destinations.id, owner),
                  inArray(s.destinations.defaultLocale, eligibleLocales),
                ),
              ),
          ),
        ),
      );
      const identity = and(
        eq(s.places.destinationId, owner),
        eq(s.places.id, placeId),
      );
      const differs = differsFrom(next);
      const changed = WRITABLE.filter(
        ([key]) => !same(key, before[key], next[key]),
      ).map(([, column]) => column.name);
      const locales = changedLocales(before.content, next.content);
      const summary = JSON.stringify({
        version: version + 1,
        changed,
        // Locale codes are not personal data: the audit may say which
        // translations changed and which a person reviewed. Never their text.
        ...(locales.length > 0 ? { locales } : {}),
        ...(review.size > 0 ? { reviewed: [...review].sort() } : {}),
        ...(fieldReview.data !== undefined
          ? { reviewed_fields: reviewFields }
          : {}),
      });
      // The batch's own name (round 3): the place and its audit row carry it,
      // and the guard reads only it. A write that changes nothing never stores
      // it, so the guard cannot mistake a lost race for a missing audit row.
      const token = crypto.randomUUID();
      let written: Written;
      try {
        written = await runBatch(o, [
          o
            .update(s.places)
            .set({
              ...next,
              version: sql`${s.places.version} + 1`,
              writeToken: token,
            })
            .where(
              and(identity, eq(s.places.version, version), eligible, differs),
            )
            .returning(),
          placeAudit(
            o,
            owner,
            placeId,
            version + 1,
            "update",
            who,
            JSON.stringify({ version }),
            summary,
            token,
          ),
          placeAuditGuard(o, owner, placeId, version + 1, token),
        ]);
      } catch (error) {
        return refused(error);
      }
      const [rows, audit] = written;
      const row = rows[0];
      if (row !== undefined) {
        assertAudited(audit);
        return { ok: true, row, changed };
      }
      // Distinguish a no-op from a refusal without reporting an unapplied
      // change as a success if the destination's default locale moved again.
      const [current] = await o
        .select({
          row: s.places,
          eligible: sql<boolean>`${eligible}`.mapWith(Boolean).as("eligible"),
          differs: sql<boolean>`${differs}`.mapWith(Boolean).as("differs"),
        })
        .from(s.places)
        .where(identity);
      if (current === undefined) return { ok: false, reason: "not_found" };
      if (current.row.version !== version)
        return { ok: false, reason: "stale" };
      if (!current.eligible || current.differs) {
        return { ok: false, reason: "ineligible" };
      }
      return { ok: true, row: current.row, changed: [] };
    },

    publish: (id: string, expectedVersion: number, actor: WriteActor) =>
      transition(o, owner, find, "publish", id, expectedVersion, actor),

    unpublish: (id: string, expectedVersion: number, actor: WriteActor) =>
      transition(o, owner, find, "unpublish", id, expectedVersion, actor),
  };
}
