import {
  check,
  foreignKey,
  index,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";

import type { ContentEntry, Locale } from "@guia-la/core";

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
    /** Per-locale { name, summary, machineTranslated }, as core's Place.content. */
    content: text("content", { mode: "json" })
      .$type<Partial<Record<Locale, ContentEntry>>>()
      .notNull(),
    ...provenance(),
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
    index("places_destination_category_idx").on(t.destinationId, t.categoryId),
    ...provenanceChecks(t, "places"),
  ],
);
