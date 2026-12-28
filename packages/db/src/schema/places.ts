import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";

import type { ContentEntry, Locale, PlaceDetails } from "@guia-la/core";

import { isJsonObject, provenance, provenanceChecks } from "./columns";
import { destinationId } from "./destinations";

export type LocalizedText = Partial<
  Record<Locale, { text: string; machineTranslated: boolean }>
>;

/** Composite primary key: a category id is unique per destination only. */
export const categories = sqliteTable(
  "categories",
  {
    id: text("id").notNull(),
    destinationId: destinationId(),
    label: text("label", { mode: "json" }).$type<LocalizedText>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.destinationId, t.id] }),
    check("categories_label_json", isJsonObject(t.label)),
  ],
);

export const places = sqliteTable(
  "places",
  {
    id: text("id").primaryKey(),
    destinationId: destinationId(),
    slug: text("slug").notNull(),
    categoryId: text("category_id").notNull(),
    lat: real("lat").notNull(),
    lng: real("lng").notNull(),
    /** Per-locale content with optional field flags, as in core's Place.content. */
    content: text("content", { mode: "json" })
      .$type<Partial<Record<Locale, ContentEntry>>>()
      .notNull(),
    ...provenance(),
    /**
     * Optimistic concurrency (07-6a): every write bumps it, and an update
     * names the version it expects or changes nothing.
     */
    version: integer("version").notNull().default(1),
    /** Who created the place; 07-6b sets it. An update never touches it. */
    createdBy: text("created_by"),
    /**
     * The token of the write that last changed this row (07-6a round 3): a
     * fresh server-generated id per mutation, carried by its audit row. The
     * batch's guard reads only this write's token, so a concurrent writer
     * that advanced the version without auditing cannot make it fire.
     */
    writeToken: text("write_token"),
    /** Optional place details (offers, howToGetThere, tips) kept outside content for rollback compatibility. */
    details: text("details", { mode: "json" }).$type<PlaceDetails>(),
  },
  (t) => [
    unique("places_destination_id_id").on(t.destinationId, t.id),
    unique("places_destination_id_slug").on(t.destinationId, t.slug),
    index("places_destination_status_idx").on(t.destinationId, t.status),
    foreignKey({
      columns: [t.destinationId, t.categoryId],
      foreignColumns: [categories.destinationId, categories.id],
    }),
    check("places_content_json", isJsonObject(t.content)),
    check(
      "places_lat_lng",
      sql`typeof(${t.lat}) IN ('real', 'integer') AND ${t.lat} BETWEEN -90 AND 90 AND typeof(${t.lng}) IN ('real', 'integer') AND ${t.lng} BETWEEN -180 AND 180`,
    ),
    index("places_destination_category_idx").on(t.destinationId, t.categoryId),
    ...provenanceChecks(t, "places"),
    // 0002 adds this as a constraint of the version column itself: SQLite
    // cannot add a table-level constraint without rebuilding the table.
    check("places_version", sql`${t.version} >= 1`),
    // 0005 adds this one the same way.
    check("places_details_json", isJsonObject(t.details)),
  ],
);
