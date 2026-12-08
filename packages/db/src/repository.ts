import { and, asc, desc, eq, lt, lte, gte, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { int, orm, str } from "./d1";
import type { D1Like, Orm } from "./d1";
import { mintDestinationId, unwrapDestinationId } from "./destination-id";
import type { DestinationId } from "./destination-id";
import * as s from "./schema";
import { tidePointsSchema } from "./validators";

export type { D1Like };

type Row<T extends { $inferSelect: unknown }> = T["$inferSelect"];
export type Status = "draft" | "published";
export interface Page {
  /** Integer 1..100, default 50. */
  limit?: number;
  /** Integer 0..100000, default 0. */
  offset?: number;
}
export interface ListOptions extends Page {
  status?: Status;
}
export interface PlaceListOptions extends ListOptions {
  /** Only places of this category (a category id of the same destination). */
  categoryId?: string;
}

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
  places: Omit<Slugged<Row<typeof s.places>>, "list"> & {
    list(options?: PlaceListOptions): Promise<Row<typeof s.places>[]>;
  };
  media: ById<Row<typeof s.media>> & {
    forPlace(placeId: string): Promise<Row<typeof s.media>[]>;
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
  localServices: Slugged<Row<typeof s.localServices>>;
  guides: Slugged<Row<typeof s.guides>>;
  trails: Slugged<Row<typeof s.trails>>;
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

export function forDestination(
  db: D1Like,
  destinationId: DestinationId,
): Repository {
  const owner = unwrapDestinationId(destinationId, db);
  const o = orm(db);
  const first = async <R>(rows: Promise<R[]>) => (await rows)[0] ?? null;

  const cat = s.categories;
  const med = s.media;
  const boat = s.boatSchedules;
  const tide = s.tideObservations;
  const fetch = s.tideFetchStatus;
  const mine = (t: { destinationId: Parameters<typeof eq>[0] }) =>
    eq(t.destinationId, owner);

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
    places: slugged(o, s.places, owner),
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
    localServices: slugged(o, s.localServices, owner),
    guides: slugged(o, s.guides, owner),
    trails: slugged(o, s.trails, owner),
  };
}

export interface EditorRole {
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
  r: { id: string; slug: string; role: "editor" | "admin" },
): EditorRole => ({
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
