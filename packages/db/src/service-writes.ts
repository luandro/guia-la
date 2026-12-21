// Editor local service writes (08-5c), on the pattern of the place writes
// (07-6a, 07-6b): each write is ONE batch of the mutation with RETURNING, its
// audit row, and a guard statement that fails when the mutation changed a row
// and the audit insert wrote none. destination_id, id, status, version and
// created_by are never input.
//
// Consent (D-13b, spec req. 7): a contact may be published only with the
// person's consent. The table refuses publish_contact without contact_consent
// (local_services_contact_consent); a write that would leave that state is
// refused here first, as consent_required. Withdrawing consent also stops
// publishing the contact in the same write, so a withdrawal can never be
// refused or leave the number public. The audit row names the columns that
// changed (contact_consent, publish_contact, contact_phone ...), never values:
// who recorded a consent decision, and when, is in the audit trail.
import { isBlank, isSlug, UI_LOCALES } from "@guia-la/core";
import { and, eq, exists, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";

import { errorText, int, str } from "./d1";
import type { Orm } from "./d1";
import { assertAudited, auditActor, instantOf } from "./place-audit";
import type { StatementReport, WriteAction, WriteAudit } from "./place-audit";
import type {
  Row,
  ServiceCreateInput,
  ServicePatch,
  ServiceWriteFailure,
  ServiceWriteResult,
  WriteActor,
} from "./repository";
import * as s from "./schema";
import { placeContentSchema } from "./validators";

type ServiceRow = Row<typeof s.localServices>;
const t = s.localServices;

/** The columns an editor may write, in table order. */
const WRITABLE = [
  ["slug", t.slug],
  ["placeId", t.placeId],
  ["content", t.content],
  ["contactPhone", t.contactPhone],
  ["contactEmail", t.contactEmail],
  ["contactConsent", t.contactConsent],
  ["publishContact", t.publishContact],
  ["source", t.source],
  ["sourceUrl", t.sourceUrl],
  ["checkedAt", t.checkedAt],
  ["license", t.license],
] as const;
type Field = (typeof WRITABLE)[number][0];
type Values = { [K in Field]: ServiceCreateInput[K] };

const ALL: readonly string[] = Object.freeze(
  WRITABLE.map(([, column]) => column.name),
);

/** The provenance markers the audit row holds instead of any value of the row. */
const SOURCE = "redacted";
const SOURCE_URL = "https://redacted.invalid";
const ENTITY = "local_service";

const bad = (what: string) => new RangeError("invalid " + what);

function nonBlank(value: unknown, what: string): string {
  if (typeof value !== "string" || isBlank(value)) throw bad(what);
  return value;
}

/** An http(s) URL the public contract's z.url() also accepts. */
function httpUrl(value: unknown, what: string): string {
  if (
    typeof value !== "string" ||
    !/^(?:http|https):\/\/.+$/s.test(value) ||
    !z.url().safeParse(value).success
  ) {
    throw bad(what);
  }
  return value;
}

/**
 * The public contract's slug (slugSchema in packages/contracts): kebab-case
 * ASCII, at most 100 characters, so a published service is never dropped
 * from the directory for its slug (Codex review on #172).
 */
function publicSlug(value: unknown): string {
  const slug = str(value, "slug", 100);
  if (!isSlug(slug)) throw bad("slug");
  return slug;
}

/** A contact value: null, or bounded non-blank text. Its shape is the API contract's to judge. */
function contact(value: unknown, what: string): string | null {
  if (value === null) return null;
  if (typeof value !== "string" || isBlank(value) || value.length > 254) {
    throw bad(what);
  }
  return value;
}

function flag(value: unknown, what: string): boolean {
  if (typeof value !== "boolean") throw bad(what);
  return value;
}

function contentOf(value: unknown): ServiceRow["content"] {
  const parsed = placeContentSchema.safeParse(value);
  if (!parsed.success) throw bad("content");
  return Object.fromEntries(
    Object.entries(parsed.data).filter(([, entry]) => entry !== undefined),
  );
}

function checked(field: Field, value: unknown): unknown {
  switch (field) {
    case "slug":
      return publicSlug(value);
    case "placeId":
      return str(value, "placeId", 200);
    case "content":
      return contentOf(value);
    case "contactPhone":
    case "contactEmail":
      return contact(value, field);
    case "contactConsent":
    case "publishContact":
      return flag(value, field);
    case "source":
    case "license":
      return nonBlank(value, field);
    case "sourceUrl":
      return httpUrl(value, field);
    case "checkedAt":
      return new Date(instantOf(value, field));
  }
}

function fieldsOf(value: object, what: "input" | "patch"): Partial<Values> {
  const out: Record<string, unknown> = {};
  for (const [key, raw] of Object.entries(value)) {
    const field = WRITABLE.find(([name]) => name === key);
    if (field === undefined) throw new RangeError(`unknown ${what} field`);
    out[key] = checked(field[0], raw);
  }
  return out as Partial<Values>;
}

function inputOf(input: ServiceCreateInput): Values {
  const fields = fieldsOf(input, "input");
  for (const [key] of WRITABLE) {
    if (!Object.hasOwn(fields, key)) {
      throw new RangeError("missing input field");
    }
  }
  return fields as Values;
}

/** The consent rule the table enforces too: no published contact without consent. */
const consentHolds = (v: Pick<Values, "contactConsent" | "publishContact">) =>
  !v.publishContact || v.contactConsent;

/**
 * The public contract's phone rule (servicePhoneSchema in packages/contracts
 * local-service.ts, kept equal by apps/api/test/service-contact-parity.test.ts):
 * one linear character class plus plain shape checks.
 */
function publicPhone(value: string): boolean {
  if (value.length > 32 || !/^\+?[0-9() .-]+$/.test(value)) return false;
  if (!/^\+?\(?[0-9]/.test(value) || !/[0-9]\)?$/.test(value)) return false;
  if (/[ .-]{2}/.test(value)) return false;
  const digits = value.replace(/[^0-9]/g, "").length;
  return digits >= 6 && digits <= 15;
}
const publicEmail = (value: string) => z.email().safeParse(value).success;

/**
 * A contact visitors would see (consent and the editor's choice both hold)
 * must parse as the public ServiceContact, or the directory drops the whole
 * service (Codex review on #172). A contact nobody sees is the editor's
 * record and is not judged here.
 */
export const visibleContactValid = (
  v: Pick<
    Values,
    "contactConsent" | "publishContact" | "contactPhone" | "contactEmail"
  >,
) =>
  !(v.contactConsent && v.publishContact) ||
  ((v.contactPhone === null || publicPhone(v.contactPhone)) &&
    (v.contactEmail === null || publicEmail(v.contactEmail)));

/** The UI locales whose entry could serve the service: reviewed, with a name and summary. */
function servableLocales(content: unknown): (typeof UI_LOCALES)[number][] {
  const parsed = placeContentSchema.safeParse(content);
  if (!parsed.success) return [];
  return UI_LOCALES.filter((locale) => {
    const entry = parsed.data[locale];
    return (
      entry !== undefined &&
      !entry.machineTranslated &&
      !isBlank(entry.name) &&
      !isBlank(entry.summary)
    );
  });
}

/** Complete provenance, checked no later than the write. */
const provenanceHolds = (
  v: Pick<Values, "source" | "license" | "checkedAt">,
  at: number,
) => !isBlank(v.source) && !isBlank(v.license) && v.checkedAt.getTime() <= at;

/**
 * The values a contact can be taken down with (Codex review on #172): a
 * patch made only of these is never held to content eligibility, so a
 * withdrawal of consent or a removed number always lands.
 */
const SUPPRESSION: Partial<Record<Field, unknown>> = {
  contactConsent: false,
  publishContact: false,
  contactPhone: null,
  contactEmail: null,
};
const suppressesOnly = (fields: Partial<Values>) =>
  Object.entries(fields).every(
    ([key, value]) =>
      Object.hasOwn(SUPPRESSION, key) && SUPPRESSION[key as Field] === value,
  );

function valuesOf(row: ServiceRow): Values {
  return {
    slug: row.slug,
    placeId: row.placeId,
    content: row.content,
    contactPhone: row.contactPhone,
    contactEmail: row.contactEmail,
    contactConsent: row.contactConsent,
    publishContact: row.publishContact,
    source: row.source,
    sourceUrl: row.sourceUrl,
    checkedAt: row.checkedAt,
    license: row.license,
  };
}

function same(field: Field, before: unknown, after: unknown): boolean {
  if (field === "checkedAt") {
    return (before as Date).getTime() === (after as Date).getTime();
  }
  if (field === "content") {
    return JSON.stringify(before) === JSON.stringify(after);
  }
  return before === after;
}

function differsFrom(next: Values) {
  return or(
    ...WRITABLE.map(([key, column]) => {
      const value = column.mapToDriverValue(next[key] as never);
      return column === t.content
        ? sql`json(${column}) IS NOT json(${value})`
        : sql`${column} IS NOT ${value}`;
    }),
  );
}

/**
 * The audit insert of a service write: selected from the row at its NEW
 * version, only when the statement before it changed one row, and copying no
 * value of the service (the place audit's rules, 07-6a round 2).
 */
function serviceAudit(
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
    SELECT ${sql`null`}, ${t.destinationId}, ${SOURCE}, ${SOURCE_URL}, ${
      who.at
    }, ${who.editor}, ${who.role}, ${ENTITY}, ${t.id}, ${action}, ${
      who.at
    }, ${who.route}, ${before}, ${after}, ${token}
      FROM ${t}
     WHERE ${t.destinationId} = ${owner}
       AND ${t.id} = ${id}
       AND ${t.version} = ${version}
       AND changes() = 1
  `);
}

/** The last statement of the batch: it fails, rolling the batch back, when this write's token carries no audit row. */
function serviceAuditGuard(
  o: Orm,
  owner: string,
  id: string,
  version: number,
  token: string,
) {
  const audit = s.contentAudit;
  return o
    .select({
      refused: sql`json_extract('a service write carried no audit row', '$')`,
    })
    .from(t)
    .where(
      and(
        eq(t.destinationId, owner),
        eq(t.id, id),
        eq(t.version, version),
        eq(t.writeToken, token),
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

function refused(error: unknown): { ok: false; reason: ServiceWriteFailure } {
  const text = errorText(error);
  if (/UNIQUE constraint failed/i.test(text)) {
    return { ok: false, reason: "slug_taken" };
  }
  if (/FOREIGN KEY constraint failed/i.test(text)) {
    return { ok: false, reason: "unknown_place" };
  }
  if (/CHECK constraint failed: \w*contact_consent/i.test(text)) {
    return { ok: false, reason: "consent_required" };
  }
  if (/CHECK constraint failed: \w*source_url/i.test(text)) {
    return { ok: false, reason: "invalid_source_url" };
  }
  throw error;
}

type Written = [ServiceRow[], StatementReport, unknown];
async function runBatch(o: Orm, statements: unknown[]): Promise<Written> {
  return (await o.batch(statements as never)) as never;
}

async function transition(
  o: Orm,
  owner: string,
  find: (id: string) => Promise<ServiceRow | null>,
  action: "publish" | "unpublish",
  id: string,
  expectedVersion: number,
  actor: WriteActor,
): Promise<ServiceWriteResult> {
  const serviceId = str(id, "id");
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
    actor.role === "admin" ? undefined : eq(t.createdBy, actor.actorId);
  if (action === "publish") {
    // Only a servable draft is published (Codex review on #172). The check
    // reads the row at expectedVersion; the version in the UPDATE below
    // makes sure the published content is the content checked here.
    const current = await find(serviceId);
    if (
      current !== null &&
      current.version === version &&
      current.status === "draft" &&
      (actor.role === "admin" || current.createdBy === actor.actorId)
    ) {
      const [destination] = await o
        .select({ defaultLocale: s.destinations.defaultLocale })
        .from(s.destinations)
        .where(eq(s.destinations.id, owner))
        .limit(1);
      const servable =
        destination !== undefined &&
        servableLocales(current.content).includes(destination.defaultLocale) &&
        provenanceHolds(current, who.at);
      if (!servable) return { ok: false, reason: "ineligible" };
      if (!visibleContactValid(current)) {
        return { ok: false, reason: "invalid_contact" };
      }
    }
  }
  const token = crypto.randomUUID();
  let written: Written;
  try {
    written = await runBatch(o, [
      o
        .update(t)
        .set({
          status: to,
          version: sql`${t.version} + 1`,
          writeToken: token,
        })
        .where(
          and(
            eq(t.destinationId, owner),
            eq(t.id, serviceId),
            eq(t.version, version),
            eq(t.status, from),
            mine,
          ),
        )
        .returning(),
      serviceAudit(
        o,
        owner,
        serviceId,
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
      serviceAuditGuard(o, owner, serviceId, version + 1, token),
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
  const current = await find(serviceId);
  if (current === null) return { ok: false, reason: "not_found" };
  if (actor.role !== "admin" && current.createdBy !== actor.actorId) {
    return { ok: false, reason: "not_owner" };
  }
  if (current.version !== version) return { ok: false, reason: "stale" };
  if (current.status === to) return { ok: true, row: current, changed: [] };
  return { ok: false, reason: "wrong_status" };
}

/**
 * The service writes of one destination. `find` is the destination-scoped,
 * unredacted read the merge is built from; the version inside the UPDATE,
 * not that read, decides whether a write lands.
 */
export function serviceWrites(
  o: Orm,
  owner: string,
  find: (id: string) => Promise<ServiceRow | null>,
) {
  return {
    async create(
      input: ServiceCreateInput,
      actor: WriteActor,
    ): Promise<ServiceWriteResult> {
      const values = inputOf(input);
      if (!consentHolds(values)) {
        return { ok: false, reason: "consent_required" };
      }
      if (!visibleContactValid(values)) {
        return { ok: false, reason: "invalid_contact" };
      }
      const who = auditActor(actor);
      const id = crypto.randomUUID();
      const token = crypto.randomUUID();
      let written: Written;
      try {
        written = await runBatch(o, [
          o
            .insert(t)
            .values({
              id,
              destinationId: owner,
              ...values,
              status: "draft",
              version: 1,
              createdBy: str(actor.actorId, "actorId"),
              writeToken: token,
            })
            .returning(),
          serviceAudit(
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
          serviceAuditGuard(o, owner, id, 1, token),
        ]);
      } catch (error) {
        return refused(error);
      }
      const [rows, audit] = written;
      const row = rows[0];
      if (row === undefined)
        throw new Error("a service create returned no row");
      assertAudited(audit);
      return { ok: true, row, changed: ALL };
    },

    async update(
      id: string,
      expectedVersion: number,
      patch: ServicePatch,
      actor: WriteActor,
    ): Promise<ServiceWriteResult> {
      const serviceId = str(id, "id");
      const version = int(
        expectedVersion,
        "expectedVersion",
        1,
        Number.MAX_SAFE_INTEGER,
      );
      const fields = fieldsOf(patch, "patch");
      if (Object.keys(fields).length === 0) {
        throw new RangeError("a patch sets no field");
      }
      const who = auditActor(actor);
      const before = await find(serviceId);
      if (before === null) return { ok: false, reason: "not_found" };
      if (before.version !== version) return { ok: false, reason: "stale" };
      const next: Values = {
        ...valuesOf(before),
        ...fields,
        content:
          fields.content === undefined
            ? before.content
            : { ...before.content, ...fields.content },
      };
      // A withdrawal of consent also stops publishing the contact, unless the
      // same patch asks to keep publishing it, which is refused below.
      if (
        fields.contactConsent === false &&
        fields.publishContact === undefined
      ) {
        next.publishContact = false;
      }
      if (!consentHolds(next)) {
        return { ok: false, reason: "consent_required" };
      }
      // Taking a contact down never waits on fixing it first.
      if (!suppressesOnly(fields) && !visibleContactValid(next)) {
        return { ok: false, reason: "invalid_contact" };
      }
      // A published service keeps what made it servable: a reviewed entry in
      // the destination's default locale and complete provenance. Taking a
      // contact down is exempt, so consent can always be withdrawn.
      const eligible = suppressesOnly(fields)
        ? sql`1`
        : or(
            eq(t.status, "draft"),
            and(
              sql`${provenanceHolds(next, who.at) ? 1 : 0}`,
              exists(
                o
                  .select({ id: s.destinations.id })
                  .from(s.destinations)
                  .where(
                    and(
                      eq(s.destinations.id, owner),
                      inArray(
                        s.destinations.defaultLocale,
                        servableLocales(next.content),
                      ),
                    ),
                  ),
              ),
            ),
          );
      const identity = and(eq(t.destinationId, owner), eq(t.id, serviceId));
      const differs = differsFrom(next);
      const changed = WRITABLE.filter(
        ([key]) => !same(key, before[key], next[key]),
      ).map(([, column]) => column.name);
      const summary = JSON.stringify({ version: version + 1, changed });
      const token = crypto.randomUUID();
      let written: Written;
      try {
        written = await runBatch(o, [
          o
            .update(t)
            .set({
              ...next,
              version: sql`${t.version} + 1`,
              writeToken: token,
            })
            .where(and(identity, eq(t.version, version), eligible, differs))
            .returning(),
          serviceAudit(
            o,
            owner,
            serviceId,
            version + 1,
            "update",
            who,
            JSON.stringify({ version }),
            summary,
            token,
          ),
          serviceAuditGuard(o, owner, serviceId, version + 1, token),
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
      const [current] = await o
        .select({
          row: t,
          eligible: sql<boolean>`${eligible}`.mapWith(Boolean).as("eligible"),
          differs: sql<boolean>`${differs}`.mapWith(Boolean).as("differs"),
        })
        .from(t)
        .where(identity);
      if (current === undefined) return { ok: false, reason: "not_found" };
      if (current.row.version !== version) {
        return { ok: false, reason: "stale" };
      }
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
