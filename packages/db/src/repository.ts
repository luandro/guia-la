import type { ReviewedFields } from "@guia-la/core";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  lt,
  lte,
  sql,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import { int, orm, str } from "./d1";
import type { D1Like, Orm } from "./d1";
import { publicContact } from "./contacts";
import { ISOLATE_LEDGER, metered, readCost, readCostSince } from "./cost";
import type { CostDay, CostLedger, CostRange, RequestMeter } from "./cost";
import { mintDestinationId, unwrapDestinationId } from "./destination-id";
import type { DestinationId } from "./destination-id";
import { mediaWrites } from "./media-writes";
import { placeWrites } from "./place-writes";
import { serviceWrites } from "./service-writes";
import * as s from "./schema";
import {
  InvalidForecastError,
  tidePointsSchema,
  readWeatherPayload,
} from "./validators";
import type { WeatherPayload } from "./validators";

export type { D1Like };

/** One stored row of a table, with the column types the schema declares. */
export type Row<T extends { $inferSelect: unknown }> = T["$inferSelect"];
export type Status = "draft" | "published";
export interface Page {
  /** Integer 1..100, default 50. */
  limit?: number;
  /** Integer 0..100000, default 0. */
  offset?: number;
}
/**
 * One page of a keyset listing (07-6a round 2): rows in id order. `after` is
 * the id of the last row of the page before, so a page never skips or repeats
 * a row when rows are inserted, whatever their slugs or when they were written.
 */
export interface CursorPage {
  /** Integer 1..100, default 50. */
  limit?: number;
  /** Only rows whose id sorts after this one (text, 1..200 characters). */
  after?: string;
}
/** What a keyset page answers: at most `limit` rows, and whether a row follows the page. */
export interface CursorRows<R> {
  rows: R[];
  more: boolean;
}
export interface ListOptions extends Page {
  status?: Status;
}
export interface PlaceListOptions extends ListOptions {
  /** Only places of this category (a category id of the same destination). */
  categoryId?: string;
}

type PlaceRow = Row<typeof s.places>;

/** What an editor may set on a place. The id, destination_id, status and version are never input. */
export interface PlaceCreateInput {
  slug: string;
  categoryId: string;
  lat: number;
  lng: number;
  /** Per-locale { name, summary, machineTranslated } (D-14). */
  content: PlaceRow["content"];
  source: string;
  sourceUrl: string;
  checkedAt: Date;
  license: string;
}

/** A partial update: at least one of the fields above, and nothing else. */
export type PlacePatch = Partial<PlaceCreateInput>;

/**
 * Who wrote, where and when. The audit row keeps the grant id in its editor
 * column (owner approval: PR #75), with the role, the route pattern and the
 * instant; never the editor's email or a hash of one.
 */
export interface WriteActor {
  role: "editor" | "admin";
  /**
   * The editor_roles.id of the grant: a pseudonymous key, linkable to the
   * email in that table. It is stored as places.created_by and as the audit
   * row's editor (owner approval: PR #75), never as the email itself.
   */
  actorId: string;
  /** The route pattern, never the requested path. */
  route: string;
  /** When the write happened: from the injected clock. */
  at: Date;
}

export type PlaceWriteFailure =
  | "not_found"
  | "stale"
  | "slug_taken"
  | "unknown_category"
  | "ineligible"
  /** The place is not in the state the write needs (already published, still a draft). */
  | "wrong_status"
  /** An editor may change only a place they created; an admin any. */
  | "not_owner"
  /** The URL passed the wire contract but the source_url column CHECK refused it. */
  | "invalid_source_url";

/** `changed` names the stored columns that differ after the write, by column name. */
export type PlaceWriteResult =
  | { ok: true; row: PlaceRow; changed: readonly string[] }
  | { ok: false; reason: PlaceWriteFailure };

type ServiceRow = Row<typeof s.localServices>;

/**
 * What an editor may set on a local service (08-5c). The id, destination_id,
 * status, version and created_by are never input. The consent flags are the
 * editor's record of the person's decision: a contact may be published only
 * with consent.
 */
export interface ServiceCreateInput {
  slug: string;
  /** A place of the same destination; its category names the kind of service. */
  placeId: string;
  content: ServiceRow["content"];
  contactPhone: string | null;
  contactEmail: string | null;
  contactConsent: boolean;
  publishContact: boolean;
  source: string;
  sourceUrl: string;
  checkedAt: Date;
  license: string;
}

/** A partial update: at least one of the fields above, and nothing else. */
export type ServicePatch = Partial<ServiceCreateInput>;

export type ServiceWriteFailure =
  | "not_found"
  | "stale"
  | "slug_taken"
  /** The place is not one of this destination's. */
  | "unknown_place"
  | "ineligible"
  | "wrong_status"
  | "not_owner"
  /** The write would publish a contact without the person's consent. */
  | "consent_required"
  /**
   * The write would leave a contact visitors see that the public contract
   * (packages/contracts local-service.ts) rejects.
   */
  | "invalid_contact"
  | "invalid_source_url";

export type ServiceWriteResult =
  | { ok: true; row: ServiceRow; changed: readonly string[] }
  | { ok: false; reason: ServiceWriteFailure };

/** What an editor may register as media (07-6b). The id, owner and status are the server's. */
export interface MediaCreateInput {
  placeId: string;
  /** Metadata only: no upload or presign exists until 07-7. */
  storageKey: string;
  attribution: string;
  rightsNote: string;
  /** Per-locale alt text (D-14). */
  alt: Row<typeof s.media>["alt"];
  source: string;
  sourceUrl: string;
  checkedAt: Date;
  license: string;
}

export type MediaWriteFailure =
  /** The place is not one of this destination's (INSERT ... SELECT found none). */
  | "unknown_place"
  /** The URL passed the wire contract but the source_url column CHECK refused it. */
  | "invalid_source_url";

export type MediaWriteResult =
  | { ok: true; row: Row<typeof s.media> }
  | { ok: false; reason: MediaWriteFailure };

interface ById<R> {
  byId(id: string): Promise<R | null>;
}
interface Slugged<R> extends ById<R> {
  list(options?: ListOptions): Promise<R[]>;
  bySlug(slug: string): Promise<R | null>;
}

/** Every method adds destination_id itself; there is no unscoped query. */
export interface Repository {
  destination: { get(): Promise<Row<typeof s.destinations> | null> };
  categories: ById<Row<typeof s.categories>> & {
    list(page?: Page): Promise<Row<typeof s.categories>[]>;
  };
  places: Omit<Slugged<PlaceRow>, "list"> & {
    list(options?: PlaceListOptions): Promise<PlaceRow[]>;
    /**
     * This destination's rows among `ids`, in one query (08-5: the services
     * list reads its linked places' categories this way). At most
     * BY_IDS_MAX ids, so the statement stays under D1's bound-parameter
     * limit; an empty list answers [] without a query. Another
     * destination's id is left out exactly like a missing one.
     */
    byIds(ids: readonly string[]): Promise<PlaceRow[]>;
    /**
     * The destination's drafts in id order, one keyset page of at most
     * `limit` rows (default 50) after the row `after` names. A page never
     * skips or repeats a row when rows are inserted between two pages.
     */
    drafts(page?: CursorPage): Promise<CursorRows<PlaceRow>>;
    /**
     * A new draft at version 1 with a server-generated id, written with its
     * audit row in one batch. A category of another destination is
     * unknown_category; a slug already used in this one is slug_taken.
     */
    create(
      input: PlaceCreateInput,
      actor: WriteActor,
    ): Promise<PlaceWriteResult>;
    /**
     * Sets the patch's fields on the row only while it is at expectedVersion,
     * and writes the audit row in the same batch. A row at another version is
     * stale, a missing row (or another destination's) is not_found, and a
     * patch that changes nothing is a no-op: the row, its version and the
     * audit table stay as they are.
     *
     * `reviewed` clears whole locales and `reviewedFields` clears selected
     * fields. A reviewed locale must exist in stored or supplied content.
     */
    update(
      id: string,
      expectedVersion: number,
      patch: PlacePatch,
      actor: WriteActor,
      reviewed?: readonly string[],
      reviewedFields?: ReviewedFields,
    ): Promise<PlaceWriteResult>;
    /**
     * Publishes a draft at expectedVersion (status published, version + 1)
     * with its audit row in one batch. A missing row is not_found, another
     * version is stale, a row that is not a draft is wrong_status.
     */
    publish(
      id: string,
      expectedVersion: number,
      actor: WriteActor,
    ): Promise<PlaceWriteResult>;
    /** The reverse of publish: a published place becomes a draft again. */
    unpublish(
      id: string,
      expectedVersion: number,
      actor: WriteActor,
    ): Promise<PlaceWriteResult>;
  };
  media: ById<Row<typeof s.media>> & {
    forPlace(placeId: string): Promise<Row<typeof s.media>[]>;
    /**
     * Registers a media row as a draft, with its audit row in one batch. A
     * place of another destination (or none) is unknown_place.
     */
    create(
      input: MediaCreateInput,
      actor: WriteActor,
    ): Promise<MediaWriteResult>;
  };
  boatSchedules: ById<Row<typeof s.boatSchedules>> & {
    list(options?: ListOptions): Promise<Row<typeof s.boatSchedules>[]>;
  };
  tideObservations: {
    /** The series of a station whose window holds the instant (epoch ms). */
    covering(
      stationId: string,
      at: number,
    ): Promise<Row<typeof s.tideObservations> | null>;
    latest(stationId: string): Promise<Row<typeof s.tideObservations> | null>;
    /**
     * Series of the destination whose window overlaps [from, to] (epoch ms),
     * newest fetch first, at most `limit`; when fetchedBy is given, only rows
     * fetched at or before it count (the cutoff applies before the limit).
     */
    window(
      from: number,
      to: number,
      limit: number,
      fetchedBy?: number,
    ): Promise<Row<typeof s.tideObservations>[]>;
    /**
     * Series whose window holds the whole day [dayStart, dayEnd) (epoch ms),
     * fetched at or before fetchedBy, newest fetch first. valid_until is
     * inclusive at second precision: it covers the day when
     * valid_until >= dayEnd - 1000. limit 1..100.
     */
    coveringDay(
      dayStart: number,
      dayEnd: number,
      fetchedBy: number,
      limit: number,
    ): Promise<Row<typeof s.tideObservations>[]>;
    /**
     * The series with the latest window end strictly before the instant (epoch
     * ms); when fetchedBy is given, rows fetched after it are ignored.
     */
    endedBefore(
      at: number,
      fetchedBy?: number,
    ): Promise<Row<typeof s.tideObservations> | null>;
  };
  tideFetchStatus: {
    list(): Promise<Row<typeof s.tideFetchStatus>[]>;
    bySource(source: string): Promise<Row<typeof s.tideFetchStatus> | null>;
  };
  tideIngest: {
    /**
     * Upsert one series and mark its source ok, in ONE batch. "superseded":
     * a newer fetch already exists for this station (or this exact series was
     * already fetched at this instant); nothing changed.
     */
    storeSeries(input: {
      stationId: string;
      source: string;
      /** Frozen at the start of the run: orders the series. */
      fetchedAt: number;
      /** The successful attempt: orders the status row. */
      attemptedAt: number;
      validFrom: number;
      validUntil: number;
      points: { at: number; height_m: number }[];
    }): Promise<"stored" | "superseded">;
    /** One failed attempt. Never touches tide_observations. */
    recordFailure(input: {
      source: string;
      attemptAt: number;
      reason: string;
    }): Promise<void>;
  };
  /**
   * The last good forecast of the destination (issue #228): one row in
   * weather_forecasts, keyed by destination_id alone.
   */
  weather: {
    /** The destination's row, or null before its first attempt. */
    get(): Promise<Row<typeof s.weatherForecasts> | null>;
    /**
     * Upsert the forecast of one successful fetch. "superseded": a newer fetch
     * is already stored (or this fetch was stored at this same instant);
     * nothing changed.
     */
    store(input: {
      source: string;
      /** Freezes the run: orders the forecast and is the time of its attempt. */
      fetchedAt: number;
      /**
       * Checked here against weatherPayloadSchema, the one gate before the
       * database: anything else throws InvalidForecastError, stores nothing.
       */
      payload: unknown;
      /**
       * Asked once the shape is right, so that nobody has to check it twice:
       * may this forecast replace the stored one? A no is refused the same way.
       */
      usable?: (payload: WeatherPayload) => boolean;
    }): Promise<"stored" | "superseded">;
    /** One failed attempt. Never touches payload or fetched_at. */
    recordFailure(input: {
      source: string;
      attemptAt: number;
      reason: string;
    }): Promise<void>;
  };
  /**
   * The public reads (list, bySlug, byId) null a contact unless the person
   * consented, an editor published it and the service is published. The
   * editor reads and writes below see the stored row.
   */
  localServices: Slugged<ServiceRow> & {
    /** Editor read: the stored row, contact included, of any status. */
    stored(id: string): Promise<ServiceRow | null>;
    /** Editor list: every service of the destination, any status, one keyset page in id order. */
    all(page?: CursorPage): Promise<CursorRows<ServiceRow>>;
    /** A new draft at version 1, with its audit row in one batch. */
    create(
      input: ServiceCreateInput,
      actor: WriteActor,
    ): Promise<ServiceWriteResult>;
    /** Sets the patch's fields while the row is at expectedVersion, audited in the same batch. */
    update(
      id: string,
      expectedVersion: number,
      patch: ServicePatch,
      actor: WriteActor,
    ): Promise<ServiceWriteResult>;
    publish(
      id: string,
      expectedVersion: number,
      actor: WriteActor,
    ): Promise<ServiceWriteResult>;
    unpublish(
      id: string,
      expectedVersion: number,
      actor: WriteActor,
    ): Promise<ServiceWriteResult>;
  };
  guides: Slugged<Row<typeof s.guides>>;
  trails: Slugged<Row<typeof s.trails>>;
  /**
   * What this destination's own requests cost, from the isolate's ledger
   * (07-12): only rows recorded under this destination's owner, and when
   * collection started for it.
   */
  cost: {
    read(
      range: CostRange,
      at?: Date,
    ): Promise<{ since: Date | null; rows: CostDay[] }>;
  };
}

/** Most points one tide series may carry (the read path's cap, apps/api tides.ts). */
const MAX_TIDE_POINTS = 5000;

function paging(page: Page = {}) {
  return {
    limit: page.limit === undefined ? 50 : int(page.limit, "limit", 1, 100),
    offset:
      page.offset === undefined ? 0 : int(page.offset, "offset", 0, 100_000),
  };
}
function statusOf(status: unknown): Status | undefined {
  if (status === undefined) return undefined;
  if (status !== "draft" && status !== "published") {
    throw new RangeError("invalid status");
  }
  return status;
}

/**
 * A source key exactly as the schema can store it: the CHECK only requires a
 * non-empty string after SQLite's trim(), which strips leading and trailing
 * SPACES (U+0020) and nothing else — a tab-only key is stored and valid. The
 * key is returned unchanged: the lookup must match the exact stored value.
 */
function sourceOf(source: unknown): string {
  if (typeof source !== "string" || source.replace(/^ +| +$/g, "") === "") {
    throw new RangeError("invalid source");
  }
  return source;
}

type SluggedTable =
  typeof s.places | typeof s.localServices | typeof s.guides | typeof s.trails;

/** Shared list/bySlug/byId; the owner predicate is added once, in q(). */
function slugged<T extends SluggedTable>(
  o: Orm,
  table: T,
  owner: string,
): Slugged<Row<T>> {
  const t: typeof s.places = table as never;
  const q = (...more: (SQL | undefined)[]) =>
    o
      .select()
      .from(t)
      .where(and(eq(t.destinationId, owner), ...more));
  const one = async (where: SQL) =>
    ((await q(where).limit(1))[0] ?? null) as Row<T> | null;
  return {
    async list(options: PlaceListOptions = {}) {
      const { limit, offset } = paging(options);
      const status = statusOf(options.status);
      // Only places expose categoryId in their type; other tables ignore it.
      const category =
        table === s.places && options.categoryId !== undefined
          ? eq(t.categoryId, str(options.categoryId, "categoryId"))
          : undefined;
      const rows = await q(status && eq(t.status, status), category)
        .orderBy(asc(t.slug))
        .limit(limit)
        .offset(offset);
      return rows as Row<T>[];
    },
    async bySlug(slug) {
      return one(eq(t.slug, str(slug, "slug")));
    },
    async byId(id) {
      return one(eq(t.id, str(id, "id")));
    },
  };
}

/** The most ids places.byIds takes in one call. */
export const BY_IDS_MAX = 50;

export function forDestination(
  db: D1Like,
  destinationId: DestinationId,
  cost?: { meter?: RequestMeter; ledger?: CostLedger },
): Repository {
  const owner = unwrapDestinationId(destinationId, db);
  // The meter wraps the handle every scoped statement goes through; owner is
  // the one the caller's handle names, never one a query returns.
  const o = orm(cost?.meter ? metered(db, owner, cost.meter) : db);
  const first = async <R>(rows: Promise<R[]>) => (await rows)[0] ?? null;

  const cat = s.categories;
  const med = s.media;
  const boat = s.boatSchedules;
  const tide = s.tideObservations;
  const fetch = s.tideFetchStatus;
  const weather = s.weatherForecasts;
  const mine = (t: { destinationId: Parameters<typeof eq>[0] }) =>
    eq(t.destinationId, owner);
  const places = slugged(o, s.places, owner);
  // The write methods share this scope and the destination-scoped row read.
  const writes = placeWrites(o, owner, places.byId);
  const mediaWritesOf = mediaWrites(o, owner);
  const services = slugged(o, s.localServices, owner);
  const serviceWritesOf = serviceWrites(o, owner, services.byId);
  /**
   * A contact leaves the data layer only when the person consented AND an
   * editor chose to publish it (spec req. 7): the flags themselves stay, the
   * phone and email become null otherwise.
   */
  const withContact = <R extends Row<typeof s.localServices>>(row: R): R => {
    const contact = publicContact({
      ...row,
      contactStatus: row.status,
    });
    return { ...row, contactPhone: contact.phone, contactEmail: contact.email };
  };

  return {
    destination: {
      get: () =>
        first(
          o
            .select()
            .from(s.destinations)
            .where(eq(s.destinations.id, owner))
            .limit(1),
        ),
    },
    categories: {
      async list(page) {
        const { limit, offset } = paging(page);
        return o
          .select()
          .from(cat)
          .where(mine(cat))
          .orderBy(asc(cat.id))
          .limit(limit)
          .offset(offset);
      },
      async byId(id) {
        return first(
          o
            .select()
            .from(cat)
            .where(and(mine(cat), eq(cat.id, str(id, "id"))))
            .limit(1),
        );
      },
    },
    places: {
      ...places,
      async byIds(ids) {
        if (!Array.isArray(ids) || ids.length > BY_IDS_MAX) {
          throw new RangeError("invalid ids");
        }
        const wanted = [...new Set(ids.map((id) => str(id, "id")))];
        if (wanted.length === 0) return [];
        return o
          .select()
          .from(s.places)
          .where(and(mine(s.places), inArray(s.places.id, wanted)))
          .orderBy(asc(s.places.id));
      },
      create: writes.create,
      update: writes.update,
      publish: writes.publish,
      unpublish: writes.unpublish,
      async drafts(page: CursorPage = {}) {
        const limit =
          page.limit === undefined ? 50 : int(page.limit, "limit", 1, 100);
        const after =
          page.after === undefined
            ? undefined
            : gt(s.places.id, str(page.after, "id"));
        // One row past the limit says whether a page follows; it is not answered.
        const rows = await o
          .select()
          .from(s.places)
          .where(and(mine(s.places), eq(s.places.status, "draft"), after))
          .orderBy(asc(s.places.id))
          .limit(limit + 1);
        return { rows: rows.slice(0, limit), more: rows.length > limit };
      },
    },
    media: {
      async byId(id) {
        return first(
          o
            .select()
            .from(med)
            .where(and(mine(med), eq(med.id, str(id, "id"))))
            .limit(1),
        );
      },
      async forPlace(placeId) {
        return o
          .select()
          .from(med)
          .where(and(mine(med), eq(med.placeId, str(placeId, "placeId"))))
          .orderBy(asc(med.id))
          .limit(100);
      },
      create: mediaWritesOf.create,
    },
    boatSchedules: {
      async list(options = {}) {
        const { limit, offset } = paging(options);
        const status = statusOf(options.status);
        return o
          .select()
          .from(boat)
          .where(and(mine(boat), status && eq(boat.status, status)))
          .orderBy(asc(boat.id))
          .limit(limit)
          .offset(offset);
      },
      async byId(id) {
        return first(
          o
            .select()
            .from(boat)
            .where(and(mine(boat), eq(boat.id, str(id, "id"))))
            .limit(1),
        );
      },
    },
    tideObservations: {
      async covering(stationId, at) {
        const instant = new Date(int(at, "at", 1, 8.64e15));
        return first(
          o
            .select()
            .from(tide)
            .where(
              and(
                mine(tide),
                eq(tide.stationId, str(stationId, "stationId")),
                lte(tide.validFrom, instant),
                gte(tide.validUntil, instant),
              ),
            )
            .orderBy(desc(tide.fetchedAt))
            .limit(1),
        );
      },
      async latest(stationId) {
        return first(
          o
            .select()
            .from(tide)
            .where(
              and(mine(tide), eq(tide.stationId, str(stationId, "stationId"))),
            )
            .orderBy(desc(tide.validFrom))
            .limit(1),
        );
      },
      async window(from, to, limit, fetchedBy) {
        const lo = int(from, "from", 1, 8.64e15);
        const hi = int(to, "to", 1, 8.64e15);
        if (hi < lo) throw new RangeError("to must not be before from");
        const n = int(limit, "limit", 1, 100);
        const by =
          fetchedBy === undefined
            ? undefined
            : int(fetchedBy, "fetchedBy", 1, 8.64e15);
        return o
          .select()
          .from(tide)
          .where(
            and(
              mine(tide),
              lte(tide.validFrom, new Date(hi)),
              gte(tide.validUntil, new Date(lo)),
              by === undefined ? undefined : lte(tide.fetchedAt, new Date(by)),
            ),
          )
          .orderBy(desc(tide.fetchedAt), asc(tide.id))
          .limit(n);
      },
      async coveringDay(dayStart, dayEnd, fetchedBy, limit) {
        const lo = int(dayStart, "dayStart", 1, 8.64e15);
        const hi = int(dayEnd, "dayEnd", 1, 8.64e15);
        if (hi < lo) throw new RangeError("dayEnd must not be before dayStart");
        const by = int(fetchedBy, "fetchedBy", 1, 8.64e15);
        const n = int(limit, "limit", 1, 100);
        return o
          .select()
          .from(tide)
          .where(
            and(
              mine(tide),
              lte(tide.validFrom, new Date(lo)),
              // valid_until is inclusive at second precision.
              gte(tide.validUntil, new Date(hi - 1000)),
              lte(tide.fetchedAt, new Date(by)),
            ),
          )
          .orderBy(desc(tide.fetchedAt), asc(tide.id))
          .limit(n);
      },
      async endedBefore(at, fetchedBy) {
        const instant = new Date(int(at, "at", 1, 8.64e15));
        const by =
          fetchedBy === undefined
            ? undefined
            : int(fetchedBy, "fetchedBy", 1, 8.64e15);
        return first(
          o
            .select()
            .from(tide)
            .where(
              and(
                mine(tide),
                lt(tide.validUntil, instant),
                by === undefined
                  ? undefined
                  : lte(tide.fetchedAt, new Date(by)),
              ),
            )
            .orderBy(desc(tide.validUntil), desc(tide.fetchedAt), asc(tide.id))
            .limit(1),
        );
      },
    },
    tideFetchStatus: {
      async list() {
        return o
          .select()
          .from(fetch)
          .where(mine(fetch))
          .orderBy(asc(fetch.source))
          .limit(100);
      },
      async bySource(source) {
        return first(
          o
            .select()
            .from(fetch)
            .where(and(mine(fetch), eq(fetch.source, sourceOf(source))))
            .limit(1),
        );
      },
    },
    tideIngest: {
      async storeSeries(input) {
        const stationId = str(input.stationId, "stationId");
        const source = str(sourceOf(input.source), "source");
        const fetchedAt = int(input.fetchedAt, "fetchedAt", 1, 8.64e15);
        const attemptedAt = int(input.attemptedAt, "attemptedAt", 1, 8.64e15);
        const validFrom = int(input.validFrom, "validFrom", 1, 8.64e15);
        const validUntil = int(input.validUntil, "validUntil", 1, 8.64e15);
        if (validUntil < validFrom) {
          throw new RangeError("validUntil before validFrom");
        }
        const parsed = tidePointsSchema.safeParse(input.points);
        if (!parsed.success || parsed.data.length > MAX_TIDE_POINTS) {
          throw new RangeError("invalid points");
        }
        if (parsed.data.some((p) => p.at < validFrom || p.at > validUntil)) {
          throw new RangeError("point outside the series window");
        }
        // A random id: on a rerun only the series key conflicts, so the upsert
        // reaches DO UPDATE instead of aborting on the primary key.
        const id = crypto.randomUUID();
        const series = o
          .insert(tide)
          .select(
            o
              .select({
                id: sql`${id}`.as("id"),
                destinationId: sql`${owner}`.as("destination_id"),
                stationId: sql`${stationId}`.as("station_id"),
                source: sql`${source}`.as("source"),
                fetchedAt: sql`${fetchedAt}`.as("fetched_at"),
                validFrom: sql`${validFrom}`.as("valid_from"),
                validUntil: sql`${validUntil}`.as("valid_until"),
                points: sql`${JSON.stringify(parsed.data)}`.as("points"),
              })
              .from(sql`(SELECT 1)`)
              // A late older result never inserts beside a newer fetch: the
              // guard is in SQL, never a read-then-write.
              .where(
                sql`NOT EXISTS (SELECT 1 FROM tide_observations WHERE destination_id = ${owner} AND station_id = ${stationId} AND fetched_at > ${fetchedAt})`,
              ),
          )
          .onConflictDoUpdate({
            target: [tide.destinationId, tide.stationId, tide.validFrom],
            set: {
              source: sql`excluded.source`,
              fetchedAt: sql`excluded.fetched_at`,
              validUntil: sql`excluded.valid_until`,
              points: sql`excluded.points`,
            },
            // Never another destination's row, never an older fetch.
            setWhere: and(
              eq(tide.destinationId, owner),
              sql`excluded.fetched_at > ${tide.fetchedAt}`,
            ),
          })
          .returning({ id: tide.id });
        // Gated on the series statement, which runs first in the same batch:
        // changes() is its own row count, so a superseded write (or an equal
        // replay) writes no status at all. There is no read-then-write.
        const status = o
          .insert(fetch)
          .select(
            o
              .select({
                destinationId: sql`${owner}`.as("destination_id"),
                source: sql`${source}`.as("source"),
                lastAttemptAt: sql`${attemptedAt}`.as("last_attempt_at"),
                lastSuccessAt: sql`${attemptedAt}`.as("last_success_at"),
                status: sql`'ok'`.as("status"),
                failureReason: sql`NULL`.as("failure_reason"),
              })
              .from(sql`(SELECT 1)`)
              .where(sql`changes() = 1`),
          )
          .onConflictDoUpdate({
            target: [fetch.destinationId, fetch.source],
            set: {
              lastAttemptAt: new Date(attemptedAt),
              lastSuccessAt: new Date(attemptedAt),
              status: "ok",
              failureReason: null,
            },
            // Monotonic: an older success never rewinds a newer attempt;
            // on a tie the success wins over a failure.
            setWhere: and(
              eq(fetch.destinationId, owner),
              sql`excluded.last_attempt_at >= ${fetch.lastAttemptAt}`,
            ),
          });
        const [written] = await o.batch([series, status]);
        return ((written as { id: string }[] | undefined) ?? []).length > 0
          ? "stored"
          : "superseded";
      },
      async recordFailure(input) {
        const source = str(sourceOf(input.source), "source");
        const attemptAt = int(input.attemptAt, "attemptAt", 1, 8.64e15);
        const reason = str(input.reason, "reason", 200);
        await o
          .insert(fetch)
          .values({
            destinationId: owner,
            source,
            lastAttemptAt: new Date(attemptAt),
            lastSuccessAt: null,
            status: "failed",
            failureReason: reason,
          })
          .onConflictDoUpdate({
            target: [fetch.destinationId, fetch.source],
            set: {
              lastAttemptAt: new Date(attemptAt),
              status: "failed",
              failureReason: reason,
            },
            // last_success_at is kept: the route's last_good_fetch_at survives.
            setWhere: and(
              eq(fetch.destinationId, owner),
              sql`excluded.last_attempt_at > ${fetch.lastAttemptAt}`,
            ),
          });
      },
    },
    // The weather store (issue #228). The row holds two things with an order
    // of their own: the last good forecast (source, fetched_at, payload) and
    // the latest attempt (last_attempt_at, status, failure_reason). Each is
    // ordered against its own kind, and every guard is in the write itself,
    // never in a read the write would have to trust.
    weather: {
      get: () => first(o.select().from(weather).where(mine(weather)).limit(1)),
      async store(input) {
        const source = str(sourceOf(input.source), "source");
        const fetchedAt = int(input.fetchedAt, "fetchedAt", 1, 8.64e15);
        const payload = readWeatherPayload(input.payload);
        if (payload === null) throw new InvalidForecastError("invalid payload");
        if (input.usable?.(payload) === false) {
          throw new InvalidForecastError("unusable payload");
        }
        // The stored forecast is older than this one, or there is none yet: a
        // failure can open the row before any success, and the first success
        // must not be refused for not being newer than NULL.
        const newerForecast = sql`(${weather.fetchedAt} is null or excluded.fetched_at > ${weather.fetchedAt})`;
        // An attempt never rewinds. On a tie the success wins over a failure.
        const newerAttempt = sql`excluded.last_attempt_at >= ${weather.lastAttemptAt}`;
        // An attempt column keeps its stored value unless its guard holds.
        const attempt = (proposed: SQL, stored: SQLiteColumn) =>
          sql`case when ${newerAttempt} then ${proposed} else ${stored} end`;
        const upsert = o
          .insert(weather)
          .values({
            destinationId: owner,
            source,
            fetchedAt: new Date(fetchedAt),
            payload,
            lastAttemptAt: new Date(fetchedAt),
            status: "ok",
            failureReason: null,
          })
          .onConflictDoUpdate({
            target: [weather.destinationId],
            // The forecast columns take the proposed values outright: the
            // WHERE has already settled that this fetch replaces the stored
            // one, so no expression here depends on the order the columns
            // are assigned in. The attempt columns carry their own guard; it
            // reads the same answer before or after last_attempt_at is set
            // (N >= max(N, A) is N >= A).
            set: {
              source: sql`excluded.source`,
              fetchedAt: sql`excluded.fetched_at`,
              payload: sql`excluded.payload`,
              lastAttemptAt: attempt(
                sql`excluded.last_attempt_at`,
                weather.lastAttemptAt,
              ),
              status: attempt(sql`${"ok"}`, weather.status),
              failureReason: attempt(sql`NULL`, weather.failureReason),
            },
            // Never another destination's row, never an older or an equal
            // fetch. The attempt's guard is left out on purpose: last_attempt_at
            // is never before fetched_at (a CHECK), so a fetch at or after the
            // last attempt is a newer fetch too and passes this gate already.
            // A late success (fetched after the stored forecast, before the
            // last attempt) replaces the forecast and leaves the attempt's
            // failure in place. An older or equal fetch changes no byte, so
            // the statement returns a row only when the forecast was stored.
            setWhere: and(eq(weather.destinationId, owner), newerForecast),
          })
          .returning({ destinationId: weather.destinationId });
        // One statement, through batch() because of its RETURNING: the cost
        // meter refuses a write that reads back outside a batch.
        const [[written]] = await o.batch([upsert]);
        return written === undefined ? "superseded" : "stored";
      },
      async recordFailure(input) {
        const source = str(sourceOf(input.source), "source");
        const attemptAt = int(input.attemptAt, "attemptAt", 1, 8.64e15);
        const reason = str(input.reason, "reason", 200);
        await o
          .insert(weather)
          .values({
            destinationId: owner,
            source,
            fetchedAt: null,
            payload: null,
            lastAttemptAt: new Date(attemptAt),
            status: "failed",
            failureReason: reason,
          })
          .onConflictDoUpdate({
            target: [weather.destinationId],
            // The last good forecast stays, and source with it: it names where
            // that forecast came from, not where the latest attempt went. Only
            // the row a failure opens before any success carries the failing
            // attempt's source.
            set: {
              lastAttemptAt: sql`excluded.last_attempt_at`,
              status: sql`${"failed"}`,
              failureReason: sql`excluded.failure_reason`,
            },
            // Monotonic: an older failure never rewinds a newer attempt, and
            // one at the same instant is a replay, not a newer attempt.
            setWhere: and(
              eq(weather.destinationId, owner),
              sql`excluded.last_attempt_at > ${weather.lastAttemptAt}`,
            ),
          });
      },
    },
    localServices: {
      list: async (options) => (await services.list(options)).map(withContact),
      bySlug: async (slug) => {
        const row = await services.bySlug(slug);
        return row === null ? null : withContact(row);
      },
      byId: async (id) => {
        const row = await services.byId(id);
        return row === null ? null : withContact(row);
      },
      stored: (id) => services.byId(id),
      async all(page: CursorPage = {}) {
        const limit =
          page.limit === undefined ? 50 : int(page.limit, "limit", 1, 100);
        const after =
          page.after === undefined
            ? undefined
            : gt(s.localServices.id, str(page.after, "id"));
        const rows = await o
          .select()
          .from(s.localServices)
          .where(and(mine(s.localServices), after))
          .orderBy(asc(s.localServices.id))
          .limit(limit + 1);
        return { rows: rows.slice(0, limit), more: rows.length > limit };
      },
      create: serviceWritesOf.create,
      update: serviceWritesOf.update,
      publish: serviceWritesOf.publish,
      unpublish: serviceWritesOf.unpublish,
    },
    guides: slugged(o, s.guides, owner),
    trails: slugged(o, s.trails, owner),
    cost: {
      // No query: the ledger is in memory, and only this owner's rows leave.
      read: async (range, at) => {
        const ledger = cost?.ledger ?? ISOLATE_LEDGER;
        return {
          since: readCostSince(ledger, owner),
          rows: readCost(ledger, owner, range, at),
        };
      },
    },
  };
}

export interface EditorRole {
  /** The editor_roles row: pseudonymous, linkable to the email in that table. */
  roleId: string;
  destinationId: DestinationId;
  destinationSlug: string;
  role: "editor" | "admin";
}

const MAX_ROLES = 100;

/** Trim, lowercase, then validate the trimmed value (254 is the SMTP path limit). */
function emailOf(email: unknown): string {
  if (typeof email !== "string") throw new RangeError("invalid email");
  const normal = str(email.trim().toLowerCase(), "email", 254);
  if (!normal.includes("@")) throw new RangeError("invalid email");
  return normal;
}

const roleRows = (db: D1Like) =>
  orm(db)
    .select({
      roleId: s.editorRoles.id,
      id: s.editorRoles.destinationId,
      slug: s.destinations.slug,
      role: s.editorRoles.role,
    })
    .from(s.editorRoles)
    .innerJoin(
      s.destinations,
      eq(s.editorRoles.destinationId, s.destinations.id),
    );

const toRole = (
  db: D1Like,
  r: { roleId: string; id: string; slug: string; role: "editor" | "admin" },
): EditorRole => ({
  roleId: r.roleId,
  destinationId: mintDestinationId(db, r.id),
  destinationSlug: r.slug,
  role: r.role,
});

/**
 * The single audited exception to forDestination: the roles of one email
 * across destinations. Returns roles only (destination id and slug, role),
 * never content. It throws past 100 roles rather than truncate; use
 * resolveEditorRoleFor for one destination.
 */
export async function resolveEditorRole(
  db: D1Like,
  email: string,
): Promise<EditorRole[]> {
  const rows = await roleRows(db)
    .where(eq(s.editorRoles.email, emailOf(email)))
    .orderBy(asc(s.destinations.slug))
    .limit(MAX_ROLES + 1);
  if (rows.length > MAX_ROLES) {
    throw new Error(
      "this email has more than " +
        MAX_ROLES +
        " roles: use resolveEditorRoleFor",
    );
  }
  return rows.map((r) => toRole(db, r));
}

/** The role of one email in one destination (what the auth middleware uses), or null. */
export async function resolveEditorRoleFor(
  db: D1Like,
  email: string,
  destinationSlug: string,
): Promise<EditorRole | null> {
  const slug = str(destinationSlug, "slug");
  const [row] = await roleRows(db)
    .where(
      and(
        eq(s.editorRoles.email, emailOf(email)),
        eq(s.destinations.slug, slug),
      ),
    )
    .limit(1);
  return row ? toRole(db, row) : null;
}
