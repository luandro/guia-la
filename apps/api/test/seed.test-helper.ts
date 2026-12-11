// TEST-ONLY: two destinations with the SAME place slugs, seeded through the
// destination-scoped helpers of @guia-la/db/test-support. Every user-visible
// string carries SEED-A or SEED-B so a leak is visible in any body.
import { seedDestination, seedRows } from "@guia-la/db/test-support";

import { createApp } from "../src/app";
import { testBindings } from "./helpers.test-helper";

export const FIXED_NOW = new Date("2026-12-06T12:00:00.000Z");
const CHECKED = new Date("2026-11-01T00:00:00.000Z");

const prov = (t: "A" | "B", status: "draft" | "published" = "published") => ({
  source: "seed-" + t,
  sourceUrl: "https://example.invalid/" + t,
  checkedAt: CHECKED,
  license: "CC-BY-4.0",
  status,
});
const entry = (text: string, machineTranslated = false) => ({
  name: text,
  summary: text + " summary",
  machineTranslated,
});
const label = (text: string) => ({ en: { text, machineTranslated: false } });

/** Ids of the seeded rows. All are valid slugs, so a foreign id can be tried as a slug. */
export const IDS = {
  a: {
    place: "pa-praia",
    fonte: "pa-fonte",
    cafe: "pa-cafe",
    draft: "pa-draft",
    orphan: "pa-orfa",
  },
  b: { place: "pb-praia", solo: "pb-solo", draft: "pb-draft" },
};

export interface WorldOptions {
  /** The injected clock (default: FIXED_NOW). */
  now?: () => Date;
  /** Called after each boat-schedule page is read, to model slow reads. */
  onBoatRead?: () => void;
}

export async function world(opts: WorldOptions = {}) {
  const { repo, stand } = await testBindings();
  const a = await seedDestination(stand, {
    id: "d-a",
    slug: "cotijuba",
    name: "SEED-A destination",
    defaultLocale: "en",
    locales: ["en", "pt-BR"],
    timeZone: "America/Belem",
    flags: { boats: true },
  });
  const b = await seedDestination(stand, {
    id: "d-b",
    slug: "serra",
    name: "SEED-B destination",
    defaultLocale: "pt-BR",
    locales: ["pt-BR", "en"],
    timeZone: "America/Sao_Paulo",
  });
  for (const [d, t] of [
    [a, "A"],
    [b, "B"],
  ] as const) {
    await seedRows(stand, d, "categories", [
      { id: "beach", label: label("SEED-" + t + " beach") },
      { id: "restaurant", label: label("SEED-" + t + " restaurant") },
    ]);
  }
  await seedRows(stand, a, "places", [
    {
      id: IDS.a.place,
      slug: "praia",
      categoryId: "beach",
      lat: -1.2,
      lng: -48.6,
      content: {
        en: entry("SEED-A praia en"),
        "pt-BR": entry("SEED-A praia pt", true),
      },
      ...prov("A"),
    },
    {
      id: IDS.a.fonte,
      slug: "fonte",
      categoryId: "beach",
      lat: 0,
      lng: 0,
      content: { en: entry("SEED-A fonte en") },
      ...prov("A"),
    },
    {
      id: IDS.a.cafe,
      slug: "cafe",
      categoryId: "restaurant",
      lat: 0,
      lng: 0,
      content: { en: entry("SEED-A cafe en") },
      ...prov("A"),
    },
    {
      id: IDS.a.draft,
      slug: "rascunho",
      categoryId: "beach",
      lat: 0,
      lng: 0,
      content: { en: entry("SEED-A DRAFT") },
      ...prov("A", "draft"),
    },
    {
      // Translated name only: summary must fall back on its own.
      id: "pa-mista",
      slug: "mista",
      categoryId: "beach",
      lat: 0,
      lng: 0,
      content: {
        en: entry("SEED-A mista en"),
        // Partial on purpose (the column holds untyped JSON).
        "pt-BR": {
          name: "SEED-A mista pt",
          machineTranslated: true,
        } as unknown as ReturnType<typeof entry>,
      },
      ...prov("A"),
    },
    {
      // Passes the database checks, fails the response contract (bad URL).
      // http://%20 is the documented DB-CHECK limit (columns.ts isHttpUrl):
      // the coarse SQL guard accepts it, z.url() rejects it.
      id: "pa-ruim",
      slug: "ruim",
      categoryId: "beach",
      lat: 0,
      lng: 0,
      content: { en: entry("SEED-A ruim en") },
      ...prov("A"),
      sourceUrl: "http://%20",
    },
    {
      // Published but without default-locale (en) text: never servable.
      id: IDS.a.orphan,
      slug: "orfa",
      categoryId: "beach",
      lat: 0,
      lng: 0,
      content: { "pt-BR": entry("SEED-A orphan pt") },
      ...prov("A"),
    },
  ]);
  await seedRows(stand, b, "places", [
    {
      id: IDS.b.place,
      slug: "praia",
      categoryId: "beach",
      lat: -22,
      lng: -43,
      content: {
        "pt-BR": entry("SEED-B praia pt"),
        en: entry("SEED-B praia en"),
      },
      ...prov("B"),
    },
    {
      id: IDS.b.solo,
      slug: "solo",
      categoryId: "beach",
      lat: 0,
      lng: 0,
      content: { "pt-BR": entry("SEED-B solo pt") },
      ...prov("B"),
    },
    {
      id: IDS.b.draft,
      slug: "rascunho",
      categoryId: "beach",
      lat: 0,
      lng: 0,
      content: { "pt-BR": entry("SEED-B DRAFT") },
      ...prov("B", "draft"),
    },
  ]);
  const boat = (
    id: string,
    t: "A" | "B",
    over: Record<string, unknown> = {},
  ) => ({
    id,
    routeFrom: "SEED-" + t + " pier",
    routeTo: "SEED-" + t + " island",
    operator: "SEED-" + t + " op",
    daysOfWeek: 31, // Monday to Friday, read in the destination's local day
    departures: ["07:30", "21:30"],
    exceptions: [],
    validFrom: "2026-01-05",
    validUntil: "2026-12-31",
    ...prov(t),
    ...over,
  });
  await seedRows(stand, a, "boatSchedules", [
    boat("ba-1", "A"),
    boat("ba-draft", "A", {
      operator: "SEED-A DRAFT",
      routeFrom: "SEED-A DRAFT pier",
      status: "draft",
    }),
  ]);
  await seedRows(stand, b, "boatSchedules", [boat("bb-1", "B")]);
  // Name "" passes the database but fails the destination contract.
  await seedDestination(stand, {
    id: "d-v",
    slug: "vazio",
    name: "",
    defaultLocale: "en",
    locales: ["en"],
    timeZone: "America/Belem",
  });
  const hook = opts.onBoatRead;
  const reading: typeof repo =
    hook === undefined
      ? repo
      : {
          ...repo,
          forDestination: (id) => {
            const r = repo.forDestination(id);
            return {
              ...r,
              boatSchedules: {
                ...r.boatSchedules,
                list: async (o) => {
                  const rows = await r.boatSchedules.list(o);
                  hook();
                  return rows;
                },
              },
            };
          },
        };
  const app = createApp({ repo: reading, now: opts.now ?? (() => FIXED_NOW) });
  return {
    app,
    stand,
    get: (path: string, init: RequestInit = {}) => app.request(path, init),
  };
}
export type World = Awaited<ReturnType<typeof world>>;
