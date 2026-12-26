// A checked content file as the SQL that loads it into D1. The file is the
// whole truth at launch: loading replaces every place, boat and moto-taxi
// stand of the destination, and its tides with the published table. Once editors work in the system that would undo
// their edits, so `EDITED_SQL` lets the caller refuse first.
import {
  destinations,
  UI_LOCALES,
  WEEKDAYS,
  type Weekday,
} from "../../packages/core/src/index.ts";
import { standSlug } from "../../packages/contracts/src/checked-content.ts";
import type { CheckedContent } from "../../packages/contracts/src/checked-content.ts";
import { CATEGORIES } from "./categories.ts";
import { COTIJUBA_TIDES } from "./tide-table.ts";
import type { LaunchEnv } from "./worker-config.ts";

/** Moto-taxi stands are places to the database, not to the app. */
const DATABASE_CATEGORIES = [
  ...CATEGORIES,
  {
    id: "moto-taxi",
    label: {
      "pt-BR": "Mototáxi",
      en: "Moto-taxi",
      es: "Mototaxi",
      fr: "Moto-taxi",
      nl: "Motortaxi",
      de: "Motorradtaxi",
    },
  },
];

type Place = CheckedContent["places"][number];
type Boat = CheckedContent["boats"][number];
type Service = CheckedContent["services"][number];
type Value = string | number | null;

/** One SQL literal. D1's file loader takes no bound parameters. */
export function literal(value: Value): string {
  if (value === null) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`not a number: ${value}`);
    return String(value);
  }
  if (value.includes("\0")) throw new Error("text holds a NUL character");
  return "'" + value.replaceAll("'", "''") + "'";
}

function insert(table: string, row: Record<string, Value>): string {
  const columns = Object.keys(row);
  return (
    `INSERT INTO ${table} (${columns.join(", ")}) VALUES ` +
    `(${columns.map((c) => literal(row[c] as Value)).join(", ")});`
  );
}

/** Midday UTC, so the date reads the same in every zone of Brazil. */
const checkedInstant = (date: string) => Date.parse(`${date}T12:00:00Z`);

/** Bit 0 is Monday (packages/db boat_schedules.days_of_week). */
const weekdayMask = (days: readonly Weekday[]) =>
  days.reduce((mask, day) => mask | (1 << WEEKDAYS.indexOf(day)), 0);

/** Counts what only the editing system writes. */
export function editedSql(destination: string): string {
  const id = literal(destination);
  return (
    `SELECT (SELECT COUNT(*) FROM editor_roles WHERE destination_id = ${id})` +
    ` + (SELECT COUNT(*) FROM content_audit WHERE destination_id = ${id})` +
    " AS edited;"
  );
}

export function contentSql(content: CheckedContent, env: LaunchEnv): string {
  // Every row below is published, so this is where made-up content stops.
  if (env === "live" && content.sample) {
    throw new Error("made-up content can't go to the live site");
  }
  const { id, name, defaultLocale, timeZone } =
    destinations[content.destination];
  const provenance = (row: Place | Boat | Service) => ({
    source: row.source,
    source_url: row.sourceUrl,
    checked_at: checkedInstant(row.checkedAt),
    license: row.license,
    status: "published",
  });
  // Slugs are unique per destination, ids in the whole table.
  const rowId = (slug: string) => `${id}-${slug}`;
  const place = (slug: string, categoryId: string, row: Place | Service) =>
    insert("places", {
      id: rowId(slug),
      destination_id: id,
      slug,
      category_id: categoryId,
      lat: row.location.lat,
      lng: row.location.lng,
      content: JSON.stringify(row.content),
      ...provenance(row),
    });

  const owned = `WHERE destination_id = ${literal(id)};`;
  return [
    // Children before the rows they point at.
    `DELETE FROM local_services ${owned}`,
    `DELETE FROM media ${owned}`,
    `DELETE FROM places ${owned}`,
    `DELETE FROM boat_schedules ${owned}`,
    `DELETE FROM tide_observations ${owned}`,
    `DELETE FROM categories ${owned}`,
    insert("destinations", {
      id,
      slug: id,
      name,
      default_locale: defaultLocale,
      locales: JSON.stringify(UI_LOCALES),
      time_zone: timeZone,
    }).replace(/;$/, " ON CONFLICT (id) DO NOTHING;"),
    ...DATABASE_CATEGORIES.map((category) =>
      insert("categories", {
        id: category.id,
        destination_id: id,
        label: JSON.stringify(
          Object.fromEntries(
            Object.entries(category.label).map(([locale, text]) => [
              locale,
              { text, machineTranslated: false },
            ]),
          ),
        ),
      }),
    ),
    ...content.places.map((row) => place(row.slug, row.category, row)),
    ...content.boats.map((row) =>
      insert("boat_schedules", {
        id: rowId(row.slug),
        destination_id: id,
        route_from: row.from,
        route_to: row.to,
        operator: row.operator,
        days_of_week: weekdayMask(row.days),
        departures: JSON.stringify([...row.departures].sort()),
        exceptions: JSON.stringify(row.exceptions),
        valid_from: row.validFrom,
        valid_until: row.validUntil,
        ...provenance(row),
      }),
    ),
    ...(id === "cotijuba" ? COTIJUBA_TIDES : []).map((row) =>
      insert("tide_observations", {
        id: `${id}-${row.stationId}-${row.month}`,
        destination_id: id,
        station_id: row.stationId,
        source: row.source,
        fetched_at: row.fetchedAt,
        valid_from: row.validFrom,
        valid_until: row.validUntil,
        points: JSON.stringify(row.points),
      }),
    ),
    ...content.services.flatMap((row) => {
      const stand = standSlug(row);
      const hasPhone = row.phone === undefined ? 0 : 1;
      return [
        // A service takes its category from the place it stands at.
        place(stand, "moto-taxi", row),
        insert("local_services", {
          id: rowId(row.slug),
          destination_id: id,
          slug: row.slug,
          place_id: rowId(stand),
          content: JSON.stringify(row.content),
          contact_phone: row.phone ?? null,
          contact_consent: hasPhone,
          publish_contact: hasPhone,
          ...provenance(row),
        }),
      ];
    }),
    "",
  ].join("\n");
}
