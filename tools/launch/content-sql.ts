// A checked content file as the SQL that loads it into D1. The file is the
// whole truth at launch: loading replaces every place, boat and moto-taxi
// driver of the destination, and its tides with the published table. Once
// editors work in the system that would undo their edits, so `editedSql` lets
// the caller refuse first.
import {
  destinations,
  UI_LOCALES,
  WEEKDAYS,
  type DriverDetails,
  type Locale,
  type Vehicle,
  type Weekday,
} from "../../packages/core/src/index.ts";
import { DRIVERS_SLUG } from "../../packages/contracts/src/checked-content.ts";
import type { CheckedContent } from "../../packages/contracts/src/checked-content.ts";
import { CATEGORIES } from "./categories.ts";
import { COTIJUBA_TIDES } from "./tide-table.ts";
import type { LaunchEnv } from "./worker-config.ts";

/** A driver's entry says what they drive, in every language of the site. */
const VEHICLE_NAMES: Record<Vehicle, Record<Locale, string>> = {
  moto: {
    "pt-BR": "Mototáxi",
    en: "Moto-taxi",
    es: "Mototaxi",
    fr: "Moto-taxi",
    nl: "Mototaxi",
    de: "Mototaxi",
  },
  motorrete: {
    "pt-BR": "Motorrete",
    en: "Motorrete, a motorcycle with a covered cart",
    es: "Motorrete, una moto con carro techado",
    fr: "Motorrete, une moto avec une remorque couverte",
    nl: "Motorrete, een motor met een overdekte kar",
    de: "Motorrete, ein Motorrad mit überdachtem Anhänger",
  },
};

/** What the drivers belong to in the database. The app has no such kind. */
const DATABASE_CATEGORIES = [
  ...CATEGORIES,
  {
    id: DRIVERS_SLUG,
    label: VEHICLE_NAMES.moto,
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
  const driverContent = ({ name, vehicle }: Service) =>
    JSON.stringify(
      Object.fromEntries(
        UI_LOCALES.map((locale) => [
          locale,
          {
            name,
            summary: VEHICLE_NAMES[vehicle][locale],
            machineTranslated: false,
          },
        ]),
      ),
    );
  const driver = (row: Service): DriverDetails => ({
    vehicle: row.vehicle,
    whatsapp: row.whatsapp,
    hours: row.hours ?? null,
    area: row.area ?? null,
    price_from: row.priceFrom ?? null,
    payments: row.payments,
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
    ...content.places.map((row) => {
      const details = {
        ...(row.offers && row.offers.length > 0 ? { offers: row.offers } : {}),
        ...(row.howToGetThere ? { howToGetThere: row.howToGetThere } : {}),
        ...(row.tips ? { tips: row.tips } : {}),
      };
      return insert("places", {
        id: rowId(row.slug),
        destination_id: id,
        slug: row.slug,
        category_id: row.category,
        lat: row.location.lat,
        lng: row.location.lng,
        content: JSON.stringify(row.content),
        details:
          Object.keys(details).length > 0 ? JSON.stringify(details) : null,
        ...provenance(row),
      });
    }),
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
    // Every service row needs a place, and a driver has none (D-31). They
    // share this draft, which no page and no API answer shows. It has no text,
    // so the API refuses to publish it as a place.
    ...content.services.slice(0, 1).map((row) =>
      insert("places", {
        id: rowId(DRIVERS_SLUG),
        destination_id: id,
        slug: DRIVERS_SLUG,
        category_id: DRIVERS_SLUG,
        lat: 0,
        lng: 0,
        content: "{}",
        ...provenance(row),
        status: "draft",
      }),
    ),
    ...content.services.map((row) =>
      insert("local_services", {
        id: rowId(row.slug),
        destination_id: id,
        slug: row.slug,
        place_id: rowId(DRIVERS_SLUG),
        content: driverContent(row),
        contact_phone: row.phone,
        contact_consent: 1,
        publish_contact: 1,
        driver: JSON.stringify(driver(row)),
        ...provenance(row),
      }),
    ),
    "",
  ].join("\n");
}
