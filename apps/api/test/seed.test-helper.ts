// TEST-ONLY: two destinations with the SAME place slugs, seeded through the
// destination-scoped helpers of @guia-la/db/test-support. Every user-visible
// string carries SEED-A or SEED-B so a leak is visible in any body.
import {
  seedDestination,
  seedEditorRole,
  seedRows,
} from "@guia-la/db/test-support";

import { createApp } from "../src/app";
import { staticKeySource } from "../src/auth/jwks";
import type { CfPlan } from "../src/plan";
import { accessConfig, accessKeys } from "./auth/keys.test-helper";
import { testBindings } from "./helpers.test-helper";

/**
 * The editors world() seeds through @guia-la/db/test-support: one editor per
 * destination and an admin on A. `stranger` is an Access user with no role.
 */
export const EDITORS = {
  a: "editor-a@example.org",
  b: "editor-b@example.org",
  adminA: "admin-a@example.org",
  stranger: "stranger@example.org",
} as const;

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

/** Seeded IDs are valid slugs. The published Cotijuba place also has a UUID for admin writes. */
export const IDS = {
  a: {
    place: "d1e0f4a2-4722-4ce6-8e3a-020e5579fc99",
    fonte: "pa-fonte",
    cafe: "pa-cafe",
    draft: "pa-draft",
    orphan: "pa-orfa",
  },
  b: { place: "pb-praia", solo: "pb-solo", draft: "pb-draft" },
};

/**
 * The published local service of each destination (08-5): same slug
 * "mototaxi" in both, named by UUID for the editor routes, and created by
 * that destination's editor grant so its owner can change its state.
 */
export const SERVICE = {
  a: "5e0d1c2b-3a49-4f8e-9d7c-6b5a4f3e2d11",
  b: "6f1e2d3c-4b5a-4e9f-8a7b-6c5d4e3f2a22",
} as const;

export interface WorldOptions {
  /** The injected clock (default: FIXED_NOW). */
  now?: () => Date;
  /** Seed a covering series and a fetch status per destination (default true). */
  tides?: boolean;
  /** Called after each boat-schedule page is read, to model slow reads. */
  onBoatRead?: () => void;
  /** The Cloudflare plan the app runs under (default free, 07-14). */
  plan?: CfPlan;
  /** The RATE_LIMITER binding, when the deployment has one (07-14). */
  rateLimiter?: unknown;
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
  // 08-5: one published local service per destination under the same slug,
  // with a consented, editor-published synthetic phone.
  for (const [d, t, placeId] of [
    [a, "A", IDS.a.place],
    [b, "B", IDS.b.place],
  ] as const) {
    await seedRows(stand, d, "localServices", [
      {
        id: t === "A" ? SERVICE.a : SERVICE.b,
        createdBy: t === "A" ? "role-a-editor" : "role-b-editor",
        slug: "mototaxi",
        placeId,
        content:
          t === "A"
            ? { en: entry("SEED-A mototaxi en") }
            : { "pt-BR": entry("SEED-B mototaxi pt") },
        contactPhone: t === "A" ? "+55 91 90000-0100" : "+55 21 90000-0200",
        contactEmail: null,
        contactConsent: true,
        publishContact: true,
        ...prov(t),
      },
    ]);
  }
  if (opts.tides !== false) {
    for (const [d, t, base] of [
      [a, "A", 1],
      [b, "B", 9],
    ] as const) {
      // UTC-3 zones: local Sunday 2026-12-06 is 03:00Z to 03:00Z next day.
      await seedRows(stand, d, "tideObservations", [
        {
          id: "t" + t.toLowerCase() + "-1",
          stationId: "SEED-" + t + "-station",
          source: "SEED-" + t + "-src",
          fetchedAt: new Date("2026-12-05T12:00:00Z"),
          validFrom: new Date("2026-12-01T03:00:00Z"),
          validUntil: new Date("2026-12-31T02:59:59Z"),
          points: [
            { at: Date.parse("2026-12-06T01:00:00Z"), height_m: base + 0.1 },
            { at: Date.parse("2026-12-06T04:10:00Z"), height_m: base + 0.2 },
            { at: Date.parse("2026-12-06T10:25:00Z"), height_m: base + 0.3 },
            { at: Date.parse("2026-12-06T16:40:00Z"), height_m: base + 0.4 },
            { at: Date.parse("2026-12-06T22:55:00Z"), height_m: base + 0.5 },
            { at: Date.parse("2026-12-07T05:00:00Z"), height_m: base + 0.6 },
          ],
        },
      ]);
      await seedRows(stand, d, "tideFetchStatus", [
        {
          source: "SEED-" + t + "-src",
          lastAttemptAt: new Date("2026-12-05T12:00:00Z"),
          lastSuccessAt: new Date("2026-12-05T12:00:00Z"),
          status: t === "A" ? "ok" : "failed",
          failureReason: t === "A" ? null : "SEED-B provider down",
        },
      ]);
    }
  }
  // Name "" passes the database but fails the destination contract.
  await seedDestination(stand, {
    id: "d-v",
    slug: "vazio",
    name: "",
    defaultLocale: "en",
    locales: ["en"],
    timeZone: "America/Belem",
  });
  for (const [owner, row] of [
    [a, { id: "role-a-editor", email: EDITORS.a, role: "editor" }],
    [b, { id: "role-b-editor", email: EDITORS.b, role: "editor" }],
    [a, { id: "role-a-admin", email: EDITORS.adminA, role: "admin" }],
  ] as const) {
    await seedEditorRole(stand, owner, row);
  }
  const ring = await accessKeys();
  const hook = opts.onBoatRead;
  const reading: typeof repo =
    hook === undefined
      ? repo
      : {
          ...repo,
          forDestination: (id, meter) => {
            const r = repo.forDestination(id, meter);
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
  const auth = { config: accessConfig(), keys: staticKeySource(ring.jwks()) };
  // Seeding is not a Worker invocation: a test that seeds more rows after
  // world() starts from a fresh 50-query budget, not from what world() used.
  stand.resetInvocation();
  const app = createApp({
    repo: reading,
    now: opts.now ?? (() => FIXED_NOW),
    auth,
    plan: opts.plan,
    rateLimiter: opts.rateLimiter,
  });
  return {
    app,
    // The context the app was given: one per world, shared by its requests.
    repo: reading,
    stand,
    a,
    b,
    /** What the app was given for /v1/admin: the config and the key source. */
    auth,
    /** A valid Access token for `email` (the claim alone grants nothing). */
    token: (email: string) => ring.token({ email }),
    // Each request is its own Worker invocation (own 50-query budget), as in
    // production; seeding does not eat into it.
    get: (path: string, init: RequestInit = {}) => {
      stand.resetInvocation();
      return app.request(path, init);
    },
  };
}
export type World = Awaited<ReturnType<typeof world>>;
