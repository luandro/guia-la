import { sql } from "drizzle-orm";
import { check, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { UI_LOCALES } from "@guia-la/core";
import type { Locale } from "@guia-la/core";

import { instant, isJsonObject } from "./columns";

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
    check("destinations_flags", isJsonObject(t.flags)),
    check(
      "destinations_locales",
      sql`json_valid(${t.locales}) AND json_type(${t.locales}) = 'array' AND json_array_length(${t.locales}) > 0`,
    ),
    check(
      "destinations_default_locale",
      sql`${t.defaultLocale} IN (${sql.raw(UI_LOCALES.map((l) => "'" + l + "'").join(", "))})`,
    ),
    // No subquery is allowed in CHECK, so membership is a substring test on
    // the quoted JSON string. This does NOT validate the elements of locales
    // (an element such as "xx" or a duplicate passes): element-level
    // validation is zod-only (destinationRowSchema). No trigger, on purpose.
    // The repository write path must call destinationRowSchema (plan.md, 07-2).
    check(
      "destinations_default_in_locales",
      sql`instr(${t.locales}, '"' || ${t.defaultLocale} || '"') > 0`,
    ),
  ],
);

export const destinationId = () =>
  text("destination_id")
    .notNull()
    .references(() => destinations.id);
