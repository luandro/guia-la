import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";

import {
  instant,
  isInstant,
  isJsonArray,
  isLocalDate,
  provenance,
  provenanceChecks,
} from "./columns";
import { destinationId } from "./destinations";

/**
 * Weekday mask: bit 0 = Monday ... bit 6 = Sunday (1..127), read in the
 * destination's local day. Departures are local wall-time "HH:mm" strings in a
 * JSON array and exceptions a JSON array: the database checks the JSON type
 * only, element shape is zod's job. valid_from/valid_until are inclusive local
 * dates (text, so they compare lexically).
 */
export const boatSchedules = sqliteTable(
  "boat_schedules",
  {
    id: text("id").primaryKey(),
    destinationId: destinationId(),
    routeFrom: text("route_from").notNull(),
    routeTo: text("route_to").notNull(),
    operator: text("operator").notNull(),
    daysOfWeek: integer("days_of_week").notNull(),
    departures: text("departures", { mode: "json" })
      .$type<string[]>()
      .notNull(),
    exceptions: text("exceptions", { mode: "json" })
      .$type<unknown[]>()
      .notNull()
      .default(sql`'[]'`),
    validFrom: text("valid_from").notNull(),
    validUntil: text("valid_until").notNull(),
    ...provenance(),
  },
  (t) => [
    unique("boat_schedules_destination_id_id").on(t.destinationId, t.id),
    index("boat_schedules_destination_status_idx").on(
      t.destinationId,
      t.status,
    ),
    check(
      "boat_schedules_days_of_week",
      sql`typeof(${t.daysOfWeek}) = 'integer' AND ${t.daysOfWeek} BETWEEN 1 AND 127`,
    ),
    unique("boat_schedules_route_start").on(
      t.destinationId,
      t.routeFrom,
      t.routeTo,
      t.operator,
      t.validFrom,
    ),
    check(
      "boat_schedules_names",
      sql`length(trim(${t.routeFrom})) > 0 AND length(trim(${t.routeTo})) > 0 AND length(trim(${t.operator})) > 0`,
    ),
    check("boat_schedules_departures", isJsonArray(t.departures)),
    check("boat_schedules_exceptions", isJsonArray(t.exceptions)),
    check("boat_schedules_valid_from", isLocalDate(t.validFrom)),
    check("boat_schedules_valid_until", isLocalDate(t.validUntil)),
    check("boat_schedules_window", sql`${t.validUntil} >= ${t.validFrom}`),
    ...provenanceChecks(t, "boat_schedules"),
  ],
);

/** A fetched series. Real data only: a failed fetch writes tide_fetch_status, never a row here. */
export const tideObservations = sqliteTable(
  "tide_observations",
  {
    id: text("id").primaryKey(),
    destinationId: destinationId(),
    stationId: text("station_id").notNull(),
    source: text("source").notNull(),
    fetchedAt: instant("fetched_at").notNull(),
    validFrom: instant("valid_from").notNull(),
    /** Inclusive at second precision: a series ending at 23:59:59 local still covers that local day (07-4c). */
    validUntil: instant("valid_until").notNull(),
    /** JSON array of { at (UTC epoch ms), height_m }, strictly increasing; shape is tidePointsSchema (validators.ts). */
    points: text("points", { mode: "json" }).$type<unknown[]>().notNull(),
  },
  (t) => [
    unique("tide_observations_destination_id_id").on(t.destinationId, t.id),
    // Re-running the same window is idempotent (07-9).
    unique("tide_observations_series").on(
      t.destinationId,
      t.stationId,
      t.validFrom,
    ),
    index("tide_observations_destination_station_idx").on(
      t.destinationId,
      t.stationId,
      t.validFrom,
    ),
    check(
      "tide_observations_source_station",
      sql`length(trim(${t.source})) > 0 AND length(trim(${t.stationId})) > 0`,
    ),
    check("tide_observations_fetched_at", isInstant(t.fetchedAt)),
    check("tide_observations_valid_from", isInstant(t.validFrom)),
    check("tide_observations_valid_until", isInstant(t.validUntil)),
    check("tide_observations_window", sql`${t.validUntil} >= ${t.validFrom}`),
    check(
      "tide_observations_points",
      sql`${isJsonArray(t.points)} AND json_array_length(${t.points}) > 0 AND json_type(json_extract(${t.points}, '$[0]')) = 'object'`,
    ),
  ],
);

/** One row per destination and source (the same name as tide_observations.source). Never holds tide values. */
export const tideFetchStatus = sqliteTable(
  "tide_fetch_status",
  {
    destinationId: destinationId(),
    source: text("source").notNull(),
    lastAttemptAt: instant("last_attempt_at").notNull(),
    lastSuccessAt: instant("last_success_at"),
    status: text("status", { enum: ["ok", "failed", "stale"] }).notNull(),
    failureReason: text("failure_reason"),
  },
  (t) => [
    primaryKey({ columns: [t.destinationId, t.source] }),
    check("tide_fetch_status_source", sql`length(trim(${t.source})) > 0`),
    check(
      "tide_fetch_status_status",
      sql`${t.status} IN ('ok', 'failed', 'stale')`,
    ),
    check("tide_fetch_status_last_attempt_at", isInstant(t.lastAttemptAt)),
    check(
      "tide_fetch_status_last_success_at",
      sql`${t.lastSuccessAt} IS NULL OR (typeof(${t.lastSuccessAt}) = 'integer' AND ${t.lastSuccessAt} > 0)`,
    ),
    check(
      "tide_fetch_status_success_not_after_attempt",
      sql`${t.lastSuccessAt} IS NULL OR ${t.lastSuccessAt} <= ${t.lastAttemptAt}`,
    ),
    // ok means the latest attempt succeeded.
    check(
      "tide_fetch_status_ok_has_success",
      sql`${t.status} <> 'ok' OR ${t.lastSuccessAt} IS ${t.lastAttemptAt}`,
    ),
    check(
      "tide_fetch_status_failed_has_reason",
      sql`${t.status} <> 'failed' OR coalesce(length(trim(${t.failureReason})), 0) > 0`,
    ),
  ],
);
