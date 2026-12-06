import {
  check,
  index,
  foreignKey,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";

import { isJsonObject, provenance, provenanceChecks } from "./columns";
import { destinationId } from "./destinations";
import { places } from "./places";
import type { LocalizedText } from "./places";

// place_id is NOT NULL: a nullable member of a composite FK disables the
// check (SQLite MATCH SIMPLE), which would reopen the cross-tenant hole.
export const media = sqliteTable(
  "media",
  {
    id: text("id").primaryKey(),
    destinationId: destinationId(),
    placeId: text("place_id").notNull(),
    storageKey: text("storage_key").notNull(),
    attribution: text("attribution").notNull(),
    rightsNote: text("rights_note").notNull(),
    alt: text("alt", { mode: "json" }).$type<LocalizedText>().notNull(),
    ...provenance(),
  },
  (t) => [
    unique("media_destination_id_id").on(t.destinationId, t.id),
    foreignKey({
      columns: [t.destinationId, t.placeId],
      foreignColumns: [places.destinationId, places.id],
    }),
    check("media_alt_json", isJsonObject(t.alt)),
    index("media_destination_place_idx").on(t.destinationId, t.placeId),
    ...provenanceChecks(t, "media"),
  ],
);
