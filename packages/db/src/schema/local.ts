import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";

import type { ContentEntry, Locale } from "@guia-la/core";

import { isJsonObject, provenance, provenanceChecks } from "./columns";
import { destinationId } from "./destinations";
import { places } from "./places";

type Content = Partial<Record<Locale, ContentEntry>>;

/**
 * Business contact data. Publishing needs BOTH flags: the person agreed to be
 * listed (contact_consent) and the editor chose to show the contact
 * (publish_contact). place_id is NOT NULL for the composite FK (see media).
 */
export const localServices = sqliteTable(
  "local_services",
  {
    id: text("id").primaryKey(),
    destinationId: destinationId(),
    slug: text("slug").notNull(),
    placeId: text("place_id").notNull(),
    content: text("content", { mode: "json" }).$type<Content>().notNull(),
    contactPhone: text("contact_phone"),
    contactEmail: text("contact_email"),
    contactConsent: integer("contact_consent", { mode: "boolean" }).notNull(),
    publishContact: integer("publish_contact", { mode: "boolean" }).notNull(),
    ...provenance(),
  },
  (t) => [
    unique("local_services_destination_id_id").on(t.destinationId, t.id),
    unique("local_services_destination_id_slug").on(t.destinationId, t.slug),
    foreignKey({
      columns: [t.destinationId, t.placeId],
      foreignColumns: [places.destinationId, places.id],
    }),
    index("local_services_destination_place_idx").on(
      t.destinationId,
      t.placeId,
    ),
    index("local_services_destination_status_idx").on(
      t.destinationId,
      t.status,
    ),
    check("local_services_content_json", isJsonObject(t.content)),
    check(
      "local_services_consent_flags",
      sql`${t.contactConsent} IN (0, 1) AND ${t.publishContact} IN (0, 1)`,
    ),
    check(
      "local_services_published_consent",
      sql`${t.status} <> 'published' OR (${t.contactConsent} = 1 AND ${t.publishContact} = 1)`,
    ),
    ...provenanceChecks(t, "local_services"),
  ],
);

export const guides = sqliteTable(
  "guides",
  {
    id: text("id").primaryKey(),
    destinationId: destinationId(),
    slug: text("slug").notNull(),
    content: text("content", { mode: "json" }).$type<Content>().notNull(),
    ...provenance(),
  },
  (t) => [
    unique("guides_destination_id_id").on(t.destinationId, t.id),
    unique("guides_destination_id_slug").on(t.destinationId, t.slug),
    index("guides_destination_status_idx").on(t.destinationId, t.status),
    check("guides_content_json", isJsonObject(t.content)),
    ...provenanceChecks(t, "guides"),
  ],
);

export const trails = sqliteTable(
  "trails",
  {
    id: text("id").primaryKey(),
    destinationId: destinationId(),
    slug: text("slug").notNull(),
    content: text("content", { mode: "json" }).$type<Content>().notNull(),
    /** Length in metres; null when unknown. */
    distanceM: integer("distance_m"),
    ...provenance(),
  },
  (t) => [
    unique("trails_destination_id_id").on(t.destinationId, t.id),
    unique("trails_destination_id_slug").on(t.destinationId, t.slug),
    index("trails_destination_status_idx").on(t.destinationId, t.status),
    check("trails_content_json", isJsonObject(t.content)),
    check(
      "trails_distance_m",
      sql`${t.distanceM} IS NULL OR (typeof(${t.distanceM}) = 'integer' AND ${t.distanceM} > 0)`,
    ),
    ...provenanceChecks(t, "trails"),
  ],
);
