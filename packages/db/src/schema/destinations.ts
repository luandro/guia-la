import { sql } from "drizzle-orm";
import { check, sqliteTable, text } from "drizzle-orm/sqlite-core";

import type { Locale } from "@guia-la/core";

import { instant } from "./columns";

export const destinations = sqliteTable(
  "destinations",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    name: text("name").notNull(),
    defaultLocale: text("default_locale").$type<Locale>().notNull(),
    /** JSON array of supported locales. */
    locales: text("locales", { mode: "json" }).$type<Locale[]>().notNull(),
    /** IANA zone; schedule wall times are interpreted in it. */
    timeZone: text("time_zone").notNull(),
    /** JSON object of feature flags. */
    flags: text("flags", { mode: "json" })
      .$type<Record<string, boolean>>()
      .notNull()
      .default(sql`'{}'`),
    createdAt: instant("created_at")
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => [
    check(
      "destinations_time_zone_nonempty",
      sql`length(trim(${t.timeZone})) > 0`,
    ),
    check(
      "destinations_json",
      sql`json_valid(${t.locales}) AND json_valid(${t.flags})`,
    ),
  ],
);

export const destinationId = () =>
  text("destination_id")
    .notNull()
    .references(() => destinations.id);
