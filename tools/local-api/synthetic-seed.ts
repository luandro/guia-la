// The local API's seed: one destination, its places, boat schedules both
// ways, a tide series and moto-taxi services. Everything in it is invented,
// so every string a visitor can read starts with "Synthetic" (the intent's
// "No made-up data shown as real: the seed is synthetic and labelled").
//
// Dates are computed from the start time in the destination's zone, so the
// boats and the tides are valid on the local day the server starts. The
// fixtures in packages/fixtures are left alone: older tests pin their dates.
//
// syntheticRows() is pure: the tests, and the API's own read logic
// (parseSchedule, nextDepartures, resolveTideDay), can judge the rows without
// a database. seedSynthetic() writes them through the destination-scoped
// test-support helpers, the way the HTTP smoke seeds
// (tools/d1-parity/workerd-http.run.ts).
import type { D1Like } from "../../packages/db/src/d1.ts";
import {
  seedDestination,
  seedEditorRole,
  seedRows,
} from "../../packages/db/src/test-support.ts";
import {
  belemDateKey,
  belemInstant,
  BELEM_TIME_ZONE,
} from "../../packages/testing/src/belem.ts";

/** The first word of every visible string of the seed. */
export const LABEL = "Synthetic";
/** Who the rows claim to come from: nobody. Shown as each record's source. */
export const SYNTHETIC_SOURCE = "Synthetic seed";
const SOURCE_URL = "https://example.invalid/synthetic";
const LICENSE = "CC0-1.0";

/** The boat routes, seeded as listed: the crossing and its way back. */
export const SYNTHETIC_ROUTES = [
  { from: "Synthetic Belem terminal", to: "Synthetic Cotijuba pier" },
  { from: "Synthetic Cotijuba pier", to: "Synthetic Belem terminal" },
] as const;

/** Local days of tide the series covers, the start day included. */
export const TIDE_DAYS = 7;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** The tidal curve: a high and a low about every six hours (period 12.42 h). */
const TIDE_PERIOD_HOURS = 12.4206;
/** The hour, on the start day's local clock, of the first high water. */
const TIDE_HIGH_HOUR = 3;
const TIDE_MEAN_M = 1.5;
const TIDE_AMPLITUDE_M = 1.2;

type DestinationRow = Parameters<typeof seedDestination>[1];
type CategoryRow = Parameters<typeof seedRows<"categories">>[3][number];
type PlaceRow = Parameters<typeof seedRows<"places">>[3][number];
type BoatRow = Parameters<typeof seedRows<"boatSchedules">>[3][number];
type TideRow = Parameters<typeof seedRows<"tideObservations">>[3][number];
type StatusRow = Parameters<typeof seedRows<"tideFetchStatus">>[3][number];
type ServiceRow = Parameters<typeof seedRows<"localServices">>[3][number];
type EditorRow = Parameters<typeof seedEditorRole>[2];

/** The rows of one start, by table. */
export interface SyntheticRows {
  destination: DestinationRow;
  categories: CategoryRow[];
  places: PlaceRow[];
  boatSchedules: BoatRow[];
  tideObservations: TideRow[];
  tideFetchStatus: StatusRow[];
  localServices: ServiceRow[];
  editorRole: EditorRow;
}

const pad = (value: number) => String(value).padStart(2, "0");

/** The local calendar date `days` after "YYYY-MM-DD" (negative: before). */
export function plusDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** The Belem wall time "YYYY-MM-DDTHH:mm" as an instant. */
const wallClock = (local: string): Date => belemInstant(local);

const entry = (name: string, summary: string) => ({
  name,
  summary,
  machineTranslated: false,
});

const label = (text: string) => ({ text, machineTranslated: false });

/**
 * Hourly tide heights for `days` local days from `firstDay` (its midnight
 * included): whole metres would read as a placeholder, so the curve is a
 * cosine between 0.3 m and 2.7 m.
 */
export function tidePoints(firstDay: string, days: number) {
  const points: { at: number; height_m: number }[] = [];
  for (let day = 0; day < days; day++) {
    const date = plusDays(firstDay, day);
    for (let hour = 0; hour < 24; hour++) {
      const phase =
        ((day * 24 + hour - TIDE_HIGH_HOUR) / TIDE_PERIOD_HOURS) * 2 * Math.PI;
      points.push({
        at: wallClock(`${date}T${pad(hour)}:00`).getTime(),
        height_m:
          Math.round((TIDE_MEAN_M + TIDE_AMPLITUDE_M * Math.cos(phase)) * 100) /
          100,
      });
    }
  }
  return points;
}

/** Every row of the seed as it stands at the start instant `at`. */
export function syntheticRows(at: Date): SyntheticRows {
  // Every date of the seed hangs on the Belem calendar day of the start.
  const today = belemDateKey(at);
  const provenance = (checkedAt: Date) => ({
    source: SYNTHETIC_SOURCE,
    sourceUrl: SOURCE_URL,
    checkedAt,
    license: LICENSE,
    status: "published" as const,
  });
  const checked = provenance(new Date(at.getTime() - HOUR));

  const place = (
    id: string,
    slug: string,
    categoryId: string,
    lat: number,
    lng: number,
    pt: [string, string],
    en: [string, string],
  ): PlaceRow => ({
    id,
    slug,
    categoryId,
    lat,
    lng,
    content: {
      "pt-BR": entry(pt[0], pt[1]),
      en: entry(en[0], en[1]),
    },
    ...checked,
  });

  const boat = (
    id: string,
    direction: (typeof SYNTHETIC_ROUTES)[number],
    operator: string,
    daysOfWeek: number,
    departures: string[],
    exceptions: BoatRow["exceptions"] = [],
  ): BoatRow => ({
    id,
    routeFrom: direction.from,
    routeTo: direction.to,
    operator,
    // Every day, so a boat is coming whatever day the server starts.
    daysOfWeek,
    departures,
    exceptions,
    validFrom: plusDays(today, -30),
    validUntil: plusDays(today, 365),
    ...checked,
  });

  const [outbound, back] = SYNTHETIC_ROUTES;
  const fetchedAt = new Date(at.getTime() - 10 * MINUTE);
  const stationId = "Synthetic tide station";
  const serviceStand: PlaceRow = place(
    "pa-syn-trapiche",
    "ponto-do-trapiche",
    "moto-taxi",
    -1.243,
    -48.549,
    [
      "Synthetic Ponto do Trapiche",
      "Synthetic ponto de moto-taxi junto ao trapiche.",
    ],
    ["Synthetic Trapiche Stand", "Synthetic moto-taxi stand by the pier."],
  );

  return {
    destination: {
      id: "d-syn",
      slug: "cotijuba",
      name: "Synthetic Cotijuba",
      defaultLocale: "pt-BR",
      locales: ["pt-BR", "en", "es", "fr", "nl", "de"],
      timeZone: BELEM_TIME_ZONE,
      flags: { boats: true },
    },
    categories: [
      {
        id: "beach",
        label: {
          "pt-BR": label("Synthetic Praia"),
          en: label("Synthetic Beach"),
        },
      },
      {
        id: "restaurant",
        label: {
          "pt-BR": label("Synthetic Restaurante"),
          en: label("Synthetic Restaurant"),
        },
      },
      {
        id: "stay",
        label: {
          "pt-BR": label("Synthetic Hospedagem"),
          en: label("Synthetic Stay"),
        },
      },
      {
        id: "moto-taxi",
        label: {
          "pt-BR": label("Synthetic Moto-taxi"),
          en: label("Synthetic Moto-taxi"),
        },
      },
    ],
    places: [
      place(
        "pa-syn-ponta-norte",
        "praia-ponta-norte",
        "beach",
        -1.238,
        -48.562,
        [
          "Synthetic Praia Ponta Norte",
          "Synthetic praia na ponta norte da ilha; na maré baixa formam-se bancos de areia.",
        ],
        [
          "Synthetic Ponta Norte Beach",
          "Synthetic beach on the island's northern tip where low tide reveals sandbanks.",
        ],
      ),
      place(
        "pa-syn-farol",
        "praia-do-farol",
        "beach",
        -1.255,
        -48.541,
        [
          "Synthetic Praia do Farol",
          "Synthetic praia aberta ao vento, boa para caminhadas na areia firme.",
        ],
        [
          "Synthetic Lighthouse Beach",
          "Synthetic windswept beach, good for long walks on firm sand.",
        ],
      ),
      place(
        "pa-syn-sabor",
        "sabor-da-mata",
        "restaurant",
        -1.249,
        -48.556,
        [
          "Synthetic Sabor da Mata",
          "Synthetic cozinha regional com peixe grelhado, no meio da mata.",
        ],
        [
          "Synthetic Sabor da Mata",
          "Synthetic regional cooking with grilled fish, set in the forest.",
        ],
      ),
      place(
        "pa-syn-cais",
        "casa-do-cais",
        "stay",
        -1.236,
        -48.553,
        [
          "Synthetic Casa do Cais",
          "Synthetic pousada familiar de madeira ao lado do cais.",
        ],
        [
          "Synthetic Casa do Cais",
          "Synthetic family guesthouse beside the pier.",
        ],
      ),
      serviceStand,
    ],
    boatSchedules: [
      boat(
        "ba-syn-out-line",
        outbound,
        "Synthetic River Line",
        127,
        ["07:30", "11:00", "14:30", "18:00", "21:30"],
        // Tomorrow's late-morning boat is cancelled: the week shows a change.
        [
          {
            date: plusDays(today, 1),
            kind: "cancelled",
            departures: ["11:00"],
          },
        ],
      ),
      boat("ba-syn-back-line", back, "Synthetic River Line", 127, [
        "06:30",
        "09:30",
        "13:00",
        "16:30",
        "20:00",
      ]),
      boat("ba-syn-out-ferry", outbound, "Synthetic Island Ferry", 127, [
        "09:00",
        "15:00",
      ]),
    ],
    tideObservations: [
      {
        id: "ti-syn-1",
        stationId,
        source: "Synthetic tide provider",
        fetchedAt,
        // From the start day's local midnight to the midnight after the last
        // covered day: every point lies inside the window, as the ingest
        // write path requires.
        validFrom: wallClock(`${today}T00:00`),
        validUntil: wallClock(`${plusDays(today, TIDE_DAYS)}T00:00`),
        points: tidePoints(today, TIDE_DAYS),
      },
    ],
    tideFetchStatus: [
      {
        source: "Synthetic tide provider",
        lastAttemptAt: fetchedAt,
        lastSuccessAt: fetchedAt,
        status: "ok",
        failureReason: null,
      },
    ],
    localServices: [
      {
        id: "sv-syn-trapiche",
        slug: "moto-taxi-do-trapiche",
        placeId: serviceStand.id,
        createdBy: "role-synthetic-editor",
        content: {
          "pt-BR": entry(
            "Synthetic Moto-taxi do Trapiche",
            "Synthetic ponto de moto-taxi junto ao trapiche.",
          ),
          en: entry(
            "Synthetic Trapiche Moto-taxi",
            "Synthetic moto-taxi stand by the pier.",
          ),
        },
        // Area code 00, as the widget fixtures: no real number can be dialled.
        contactPhone: "(00) 0000-0101",
        contactEmail: null,
        contactConsent: true,
        publishContact: true,
        ...checked,
      },
      {
        id: "sv-syn-farol",
        slug: "moto-taxi-do-farol",
        placeId: serviceStand.id,
        createdBy: "role-synthetic-editor",
        content: {
          "pt-BR": entry(
            "Synthetic Moto-taxi do Farol",
            "Synthetic ponto de moto-taxi na praia do farol.",
          ),
          en: entry(
            "Synthetic Lighthouse Moto-taxi",
            "Synthetic moto-taxi stand at the lighthouse beach.",
          ),
        },
        contactPhone: "(00) 0000-0102",
        contactEmail: null,
        contactConsent: true,
        publishContact: true,
        ...checked,
      },
      {
        id: "sv-syn-vila",
        slug: "moto-taxi-da-vila",
        placeId: serviceStand.id,
        createdBy: "role-synthetic-editor",
        content: {
          "pt-BR": entry(
            "Synthetic Moto-taxi da Vila",
            "Synthetic registro sem contato publicado: o botão de ligar não aparece.",
          ),
          en: entry(
            "Synthetic Vila Moto-taxi",
            "Synthetic record without a published contact: no call button.",
          ),
        },
        contactPhone: null,
        contactEmail: null,
        contactConsent: false,
        publishContact: false,
        ...checked,
      },
    ],
    editorRole: {
      id: "role-synthetic-editor",
      email: "synthetic-editor@example.invalid",
      role: "editor",
    },
  };
}

/**
 * Write the seed of the start instant `at`: the destination first (every
 * other row is scoped to it), then each table in one batch. `tides: false`
 * leaves the tide rows out: the state before a tide table is licensed.
 */
export async function seedSynthetic(
  db: D1Like,
  at: Date,
  { tides = true }: { tides?: boolean } = {},
): Promise<void> {
  const rows = syntheticRows(at);
  const destination = await seedDestination(db, rows.destination);
  await seedRows(db, destination, "categories", rows.categories);
  await seedRows(db, destination, "places", rows.places);
  await seedRows(db, destination, "boatSchedules", rows.boatSchedules);
  if (tides) {
    await seedRows(db, destination, "tideObservations", rows.tideObservations);
    await seedRows(db, destination, "tideFetchStatus", rows.tideFetchStatus);
  }
  await seedRows(db, destination, "localServices", rows.localServices);
  await seedEditorRole(db, destination, rows.editorRole);
}
