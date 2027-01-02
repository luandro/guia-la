import { createTestD1 } from "@guia-la/testing/d1";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { abIds, AB_NOW, seedAB } from "./ab-fixture.test-helper";
import { createRepositoryContext } from "./context";
import { RequestMeter, createCostLedger, flushMeter } from "./cost";
import type { CostLedger } from "./cost";
import { resolveDestination } from "./destination-id";
import type { DestinationId } from "./destination-id";
import * as api from "./index";
import { applyMigrations } from "./migrate";
import {
  parityCaseNames,
  repositoryParityCases,
} from "./parity-cases.test-helper";
import {
  forDestination,
  resolveEditorRole,
  resolveEditorRoleFor,
} from "./repository";
import type { Repository, WriteActor } from "./repository";
import { seedDestination, seedEditorRole, seedRows } from "./test-support";

let d1: ReturnType<typeof createTestD1>;
let ab: Record<"a" | "b", DestinationId>;
let ledger: CostLedger;
let repoA: Repository;
let repoB: Repository;

beforeEach(async () => {
  d1 = createTestD1();
  await applyMigrations(d1);
  ab = await seedAB(d1);
  // Both owners hold a row, each tagged in its route, so the A/B matrix can
  // check that readCost answers the caller's rows only.
  ledger = createCostLedger();
  for (const [t, handle] of [
    ["a", ab.a],
    ["b", ab.b],
  ] as const) {
    const meter = new RequestMeter();
    await forDestination(d1, handle, { meter, ledger }).places.list();
    flushMeter(ledger, meter, "seed-" + t, new Date(AB_NOW), new Date(AB_NOW));
  }
  repoA = forDestination(d1, ab.a, { ledger });
  repoB = forDestination(d1, ab.b, { ledger });
  // Migrations and the seed run outside any Worker invocation (wrangler
  // applies the first, the second is test-only): each test starts with the
  // whole per-invocation budget for its own statements.
  d1.resetInvocation();
});

type Ids = ReturnType<typeof abIds>;
/** The 07-6a write calls' actor: the grant id, a role, a route pattern and an instant, never an email. The transitions run as an admin so the seeded NULL owner does not matter here; ownership has its own tests. */
const ACTOR: WriteActor = {
  role: "admin",
  actorId: "r1",
  route: "PATCH /v1/admin/destinations/:slug/places/:placeId",
  at: new Date(AB_NOW),
};
/** The same actor as an editor: only the seeded NULL-owner transitions need an admin. */
const EDITOR: WriteActor = { ...ACTOR, role: "editor" };
/** [call, id-keyed]: id-keyed methods must answer a foreign id exactly like a missing one. */
const CASES: Record<
  string,
  [(r: Repository, i: Ids) => Promise<unknown>, boolean]
> = {
  "destination.get": [(r) => r.destination.get(), false],
  "categories.list": [(r) => r.categories.list(), false],
  "categories.byId": [(r, i) => r.categories.byId(i.category), true],
  "places.list": [(r) => r.places.list(), false],
  "places.bySlug": [(r) => r.places.bySlug("praia"), false],
  "places.byId": [(r, i) => r.places.byId(i.place), true],
  "places.create": [
    // Written under the caller's destination with that destination's category.
    (r, i) =>
      r.places.create(
        {
          slug: "novo",
          categoryId: i.category,
          lat: 0,
          lng: 0,
          content: {
            en: {
              name: "seed-" + i.category.slice(-1),
              summary: "s",
              machineTranslated: false,
            },
          },
          source: "s",
          sourceUrl: "https://example.invalid/s",
          checkedAt: new Date(AB_NOW),
          license: "l",
        },
        EDITOR,
      ),
    false,
  ],
  "places.update": [
    (r, i) => r.places.update(i.place, 1, { lat: 7 }, EDITOR),
    true,
  ],
  // 07-6b: each transition is put in the state it needs first, so the case is
  // independent of the order it runs in.
  "places.publish": [
    async (r, i) => {
      const row = await r.places.byId(i.place);
      if (row?.status === "published") {
        await r.places.unpublish(i.place, row.version, ACTOR);
      }
      const now = await r.places.byId(i.place);
      return r.places.publish(i.place, now?.version ?? 1, ACTOR);
    },
    true,
  ],
  "places.unpublish": [
    async (r, i) => {
      const row = await r.places.byId(i.place);
      if (row?.status === "draft") {
        await r.places.publish(i.place, row.version, ACTOR);
      }
      const now = await r.places.byId(i.place);
      return r.places.unpublish(i.place, now?.version ?? 1, ACTOR);
    },
    true,
  ],
  "places.byIds": [(r, i) => r.places.byIds([i.place]), true],
  "places.drafts": [
    // The keyset draft page, with one draft of the destination to show.
    async (r, i) => {
      await r.places.create(
        {
          slug: "rascunho",
          categoryId: i.category,
          lat: 0,
          lng: 0,
          content: {
            en: {
              name: "seed-" + i.category.slice(-1),
              summary: "s",
              machineTranslated: false,
            },
          },
          source: "s",
          sourceUrl: "https://example.invalid/s",
          checkedAt: new Date(AB_NOW),
          license: "l",
        },
        EDITOR,
      );
      return r.places.drafts();
    },
    false,
  ],
  "media.byId": [(r, i) => r.media.byId(i.media), true],
  "media.forPlace": [(r, i) => r.media.forPlace(i.place), true],
  "media.create": [
    (r, i) =>
      r.media.create(
        {
          placeId: i.place,
          storageKey: "media/new.jpg",
          // Tagged with the destination so a cross row would be visible.
          attribution: "seed-" + i.place.slice(-1),
          rightsNote: "r",
          alt: {
            en: { text: "seed-" + i.place.slice(-1), machineTranslated: false },
          },
          source: "s",
          sourceUrl: "https://example.invalid/m",
          checkedAt: new Date(AB_NOW),
          license: "l",
        },
        EDITOR,
      ),
    true,
  ],
  "boatSchedules.list": [(r) => r.boatSchedules.list(), false],
  "boatSchedules.byId": [(r, i) => r.boatSchedules.byId(i.boat), true],
  "tideObservations.covering": [
    (r) => r.tideObservations.covering("st", AB_NOW + 1),
    false,
  ],
  "tideObservations.latest": [(r) => r.tideObservations.latest("st"), false],
  "tideObservations.window": [
    (r) => r.tideObservations.window(AB_NOW, AB_NOW + 1000, 10),
    false,
  ],
  "tideObservations.coveringDay": [
    (r) =>
      r.tideObservations.coveringDay(AB_NOW, AB_NOW + 1000, AB_NOW + 10_000, 5),
    false,
  ],
  "tideObservations.endedBefore": [
    (r) => r.tideObservations.endedBefore(AB_NOW + 3 * 86_400_000),
    false,
  ],
  "tideFetchStatus.list": [(r) => r.tideFetchStatus.list(), false],
  "tideFetchStatus.bySource": [
    (r) => r.tideFetchStatus.bySource("prov"),
    false,
  ],
  "tideIngest.storeSeries": [
    (r, i) =>
      r.tideIngest
        .storeSeries({
          stationId: "st-" + i.tag,
          source: "seed-" + i.tag,
          fetchedAt: AB_NOW,
          attemptedAt: AB_NOW,
          validFrom: AB_NOW,
          validUntil: AB_NOW + 86_400_000,
          points: [{ at: AB_NOW + 1000, height_m: 2 }],
        })
        .then(() => r.tideFetchStatus.bySource("seed-" + i.tag)),
    false,
  ],
  "tideIngest.recordFailure": [
    (r, i) =>
      r.tideIngest
        .recordFailure({
          source: "seed-" + i.tag,
          attemptAt: AB_NOW,
          reason: "provider_error",
        })
        .then(() => r.tideFetchStatus.bySource("seed-" + i.tag)),
    false,
  ],
  "weather.get": [(r) => r.weather.get(), false],
  "weather.store": [
    // Newer than the seeded row's forecast and its last attempt (AB_NOW +
    // 60 s), so the answer does not depend on how a late success is ordered
    // against a newer failure.
    (r, i) =>
      r.weather
        .store({
          source: "seed-" + i.tag,
          fetchedAt: AB_NOW + 120_000,
          payload: {
            hours: [
              {
                at: AB_NOW,
                temp_c: 30,
                feels_c: 36,
                humidity: 70,
                wind_kmh: 14,
                wind_deg: 90,
                code: 2,
                rain_chance: 10,
                uv: 6,
              },
            ],
            days: [
              {
                date: "2026-12-06",
                sunrise: Date.UTC(2026, 11, 6, 8, 58),
                sunset: Date.UTC(2026, 11, 6, 21, 15),
              },
            ],
          },
        })
        .then(() => r.weather.get()),
    false,
  ],
  "weather.recordFailure": [
    (r, i) =>
      r.weather
        .recordFailure({
          source: "seed-" + i.tag,
          attemptAt: AB_NOW + 120_000,
          reason: "seed-" + i.tag,
        })
        .then(() => r.weather.get()),
    false,
  ],
  "localServices.list": [(r) => r.localServices.list(), false],
  "localServices.bySlug": [(r) => r.localServices.bySlug("boatman"), false],
  "localServices.byId": [(r, i) => r.localServices.byId(i.service), true],
  // 08-5c: the editor reads and writes of a service.
  "localServices.stored": [(r, i) => r.localServices.stored(i.service), true],
  "localServices.all": [(r) => r.localServices.all(), false],
  "localServices.create": [
    (r, i) =>
      r.localServices.create(
        {
          slug: "novo-servico",
          placeId: i.place,
          content: {
            en: {
              name: "seed-" + i.category.slice(-1),
              summary: "s",
              machineTranslated: false,
            },
          },
          contactPhone: null,
          contactEmail: null,
          contactConsent: false,
          publishContact: false,
          source: "s",
          sourceUrl: "https://example.invalid/s",
          checkedAt: new Date(AB_NOW),
          license: "l",
        },
        EDITOR,
      ),
    false,
  ],
  "localServices.update": [
    async (r, i) => {
      const row = await r.localServices.stored(i.service);
      return r.localServices.update(
        i.service,
        row?.version ?? 1,
        { contactConsent: row?.contactConsent !== true },
        EDITOR,
      );
    },
    true,
  ],
  "localServices.publish": [
    async (r, i) => {
      const row = await r.localServices.stored(i.service);
      if (row?.status === "published") {
        await r.localServices.unpublish(i.service, row.version, ACTOR);
      }
      const now = await r.localServices.stored(i.service);
      return r.localServices.publish(i.service, now?.version ?? 1, ACTOR);
    },
    true,
  ],
  "localServices.unpublish": [
    async (r, i) => {
      const row = await r.localServices.stored(i.service);
      if (row?.status === "draft") {
        await r.localServices.publish(i.service, row.version, ACTOR);
      }
      const now = await r.localServices.stored(i.service);
      return r.localServices.unpublish(i.service, now?.version ?? 1, ACTOR);
    },
    true,
  ],
  "guides.list": [(r) => r.guides.list(), false],
  "guides.bySlug": [(r) => r.guides.bySlug("intro"), false],
  "guides.byId": [(r, i) => r.guides.byId(i.guide), true],
  "trails.list": [(r) => r.trails.list(), false],
  "trails.bySlug": [(r) => r.trails.bySlug("loop"), false],
  "trails.byId": [(r, i) => r.trails.byId(i.trail), true],
  // 07-12: the ledger is filled for both owners, each under its own route.
  "cost.read": [
    (r) => r.cost.read({ from: "2026-12-06", to: "2026-12-06" }),
    false,
  ],
};

const methodNames = (r: Repository) =>
  Object.entries(r).flatMap(([group, mod]) =>
    Object.keys(mod as object).map((m) => group + "." + m),
  );

describe("tenancy inventory", () => {
  it("every repository method has an A/B case, and every case a method", () => {
    expect(methodNames(repoA).sort()).toEqual(Object.keys(CASES).sort());
  });
});

describe("A/B matrix: every method, same slugs in both destinations", () => {
  for (const [name, [call, idKeyed]] of Object.entries(CASES)) {
    it(name + " returns zero cross rows", async () => {
      d1.resetInvocation();
      const own = JSON.stringify(await call(repoA, abIds("a")));
      expect(own).toContain("seed-a");
      expect(own).not.toContain("seed-b");
      const other = JSON.stringify(await call(repoB, abIds("b")));
      expect(other).toContain("seed-b");
      expect(other).not.toContain("seed-a");
      if (idKeyed) {
        // id enumeration: a foreign id looks exactly like a missing one.
        const foreign = await call(repoA, abIds("b"));
        const missing = await call(repoA, {
          ...abIds("b"),
          ...Object.fromEntries(
            Object.keys(abIds("b")).map((k) => [k, "none-" + k]),
          ),
        });
        expect(foreign).toEqual(missing);
      }
    });
  }

  it("the same id in both destinations resolves per destination", async () => {
    const shared = async (r: Repository) =>
      JSON.stringify(await r.categories.byId("shared"));
    expect(await shared(repoA)).toContain("seed-a");
    expect(await shared(repoA)).not.toContain("seed-b");
    expect(await shared(repoB)).not.toContain("seed-a");
  });
});

describe("the meter is transparent: every method answers the same", () => {
  // The twin is a full migration + seed. Build it in the hook (its own 10 s
  // budget), not in each test body (5 s): that setup was the timeout.
  let twin: ReturnType<typeof createTestD1>;
  let twinAb: Record<"a" | "b", DestinationId>;
  beforeEach(async () => {
    twin = createTestD1();
    await applyMigrations(twin);
    twinAb = await seedAB(twin);
    // destinations.created_at is a SQLite unixepoch() default: the twin is
    // seeded a moment after the counted database, so its one wall-clock value
    // is copied over rather than normalized away in the comparison.
    const [row] = (
      await d1
        .prepare("SELECT created_at FROM destinations WHERE id = 'd-a'")
        .all()
    ).results as { created_at: number }[];
    await twin
      .prepare("UPDATE destinations SET created_at = ? WHERE id = 'd-a'")
      .bind(row!.created_at)
      .run();
    twin.resetInvocation();
  });
  // A write generates its id. Give both sides the same sequence instead of
  // normalizing every UUID in the answer, which would also hide a corrupted
  // stable id.
  const sameIds = () => {
    let n = 0;
    return vi
      .spyOn(crypto, "randomUUID")
      .mockImplementation(
        () =>
          `00000000-0000-4000-8000-${String(n++).padStart(12, "0")}` as ReturnType<
            typeof crypto.randomUUID
          >,
      );
  };
  for (const [name, [call]] of Object.entries(CASES)) {
    it(name + " is unchanged by the meter", async () => {
      const counted = forDestination(d1, ab.a, {
        meter: new RequestMeter(),
        ledger: createCostLedger(),
      });
      const plain = forDestination(twin, twinAb.a, {
        ledger: createCostLedger(),
      });
      const countedIds = sameIds();
      let own;
      try {
        own = await call(counted, abIds("a"));
      } finally {
        countedIds.mockRestore();
      }
      const plainIds = sameIds();
      let other;
      try {
        other = await call(plain, abIds("a"));
      } finally {
        plainIds.mockRestore();
      }
      expect(own).toEqual(other);
    });
  }
});

describe("resolveDestination", () => {
  it("resolves a slug to a handle usable with forDestination", async () => {
    const h = await resolveDestination(d1, "serra");
    expect(h).not.toBeNull();
    const row = await forDestination(d1, h as DestinationId).destination.get();
    expect(row?.id).toBe("d-b");
  });
  it("an unknown slug is not found", async () => {
    expect(await resolveDestination(d1, "nowhere")).toBeNull();
  });
  it("rejects a non-string or empty slug before the query", async () => {
    await expect(resolveDestination(d1, "")).rejects.toThrow(RangeError);
    await expect(resolveDestination(d1, 5 as never)).rejects.toThrow(
      RangeError,
    );
  });
});

describe("DestinationId cannot be forged", () => {
  it("is not assignable from a string, at the type level", () => {
    // @ts-expect-error a string is not a DestinationId
    const id: DestinationId = "d-a";
    // @ts-expect-error nor is an object literal
    const lit: DestinationId = { id: "d-a" };
    // @ts-expect-error forDestination takes the handle, not a string
    expect(() => forDestination(d1, "d-a")).toThrow(TypeError);
    expect([id, lit]).toHaveLength(2);
  });
  it("a cast forgery is rejected at runtime", () => {
    expect(() => forDestination(d1, "d-a" as never)).toThrow(TypeError);
    expect(() => forDestination(d1, { id: "d-a" } as never)).toThrow(TypeError);
  });
  it("index exports no unscoped query or minting function", () => {
    expect(Object.keys(api).sort()).toEqual([
      "InvalidForecastError",
      "createCostLedger",
      "createRepositoryContext",
      "forDestination",
      "readWeatherPayload",
      "resolveDestination",
      "resolveEditorRole",
      "resolveEditorRoleFor",
      "utcDay",
      "visibleContactValid",
      "weatherPayloadSchema",
    ]);
  });
});

describe("a handle is bound to the database that issued it", () => {
  let other: ReturnType<typeof createTestD1>;
  beforeEach(async () => {
    other = createTestD1();
    await applyMigrations(other);
    await seedAB(other);
  });
  it("a handle minted on db1 throws on db2 even with the same id", () => {
    expect(() => forDestination(other, ab.a)).toThrow(TypeError);
    expect(() =>
      createRepositoryContext({ DB: other }).forDestination(ab.a),
    ).toThrow(TypeError);
  });
  it("role-issued handles are bound too", async () => {
    const [role] = await resolveEditorRole(d1, "ed@example.org");
    expect(() => forDestination(other, role!.destinationId)).toThrow(TypeError);
  });
  it("seeding with a foreign handle is rejected before any write", async () => {
    const row = {
      id: "g-x",
      slug: "x",
      content: { en: { name: "n", summary: "s", machineTranslated: false } },
      source: "s",
      sourceUrl: "https://example.invalid/s",
      checkedAt: new Date(AB_NOW),
      license: "l",
    };
    await expect(seedRows(other, ab.a, "guides", [row])).rejects.toThrow(
      TypeError,
    );
    await expect(
      seedEditorRole(other, ab.a, {
        id: "r9",
        email: "z@example.org",
        role: "editor",
      }),
    ).rejects.toThrow(TypeError);
  });
});

describe("resolveEditorRoleFor, the lookup 07-5 uses", () => {
  it("returns the one role for that destination", async () => {
    const role = await resolveEditorRoleFor(d1, " ED@Example.org ", "serra");
    expect(role).toMatchObject({ destinationSlug: "serra", role: "admin" });
    expect(Object.keys(role!).sort()).toEqual([
      "destinationId",
      "destinationSlug",
      "role",
      "roleId",
    ]);
    const row = await forDestination(d1, role!.destinationId).destination.get();
    expect(row?.slug).toBe("serra");
  });
  it("is null without a role there, or for an unknown destination", async () => {
    expect(
      await resolveEditorRoleFor(d1, "other@example.org", "serra"),
    ).toBeNull();
    expect(
      await resolveEditorRoleFor(d1, "ed@example.org", "nowhere"),
    ).toBeNull();
  });
  it("rejects a malformed email or slug", async () => {
    await expect(resolveEditorRoleFor(d1, "no-at", "serra")).rejects.toThrow(
      RangeError,
    );
    await expect(
      resolveEditorRoleFor(d1, "ed@example.org", ""),
    ).rejects.toThrow(RangeError);
  });
});

describe("resolveEditorRole never truncates silently", () => {
  it("lists 100 roles, and throws for 101 instead of capping", async () => {
    const email = "many@example.org";
    for (let n = 0; n < 101; n++) {
      d1.resetInvocation();
      const h = await seedDestination(d1, {
        id: "x" + n,
        slug: "x" + n,
        name: "x",
        defaultLocale: "en",
        locales: ["en"],
        timeZone: "America/Belem",
      });
      await seedEditorRole(d1, h, { id: "xr" + n, email, role: "editor" });
      d1.resetInvocation();
      if (n === 99)
        expect(await resolveEditorRole(d1, email)).toHaveLength(100);
    }
    await expect(resolveEditorRole(d1, email)).rejects.toThrow(/more than 100/);
    expect((await resolveEditorRoleFor(d1, email, "x100"))?.role).toBe(
      "editor",
    );
  });
});

describe("email and slug validation is shared by reads and writes", () => {
  const base = {
    id: "dz",
    name: "Z",
    defaultLocale: "en" as const,
    locales: ["en" as const],
    timeZone: "America/Belem",
  };
  it("validates the trimmed email against a 254 cap", async () => {
    const ok = "a".repeat(240) + "@x.org";
    expect(await resolveEditorRole(d1, "  " + ok + "  ")).toEqual([]);
    await expect(
      resolveEditorRole(d1, "a".repeat(250) + "@x.org"),
    ).rejects.toThrow(RangeError);
  });
  it("seedDestination applies the read-side slug rule", async () => {
    await expect(seedDestination(d1, { ...base, slug: "" })).rejects.toThrow(
      RangeError,
    );
    await expect(
      seedDestination(d1, { ...base, slug: "s".repeat(201) }),
    ).rejects.toThrow(RangeError);
  });
  it("seedRows applies the read-side slug and id rules before inserting", async () => {
    const row = (over: object) => ({
      id: "g-y",
      slug: "y",
      content: { en: { name: "n", summary: "s", machineTranslated: false } },
      source: "s",
      sourceUrl: "https://example.invalid/s",
      checkedAt: new Date(AB_NOW),
      license: "l",
      ...over,
    });
    await expect(
      seedRows(d1, ab.a, "guides", [row({ slug: "" })]),
    ).rejects.toThrow(RangeError);
    await expect(
      seedRows(d1, ab.a, "guides", [row({ slug: "s".repeat(201) })]),
    ).rejects.toThrow(RangeError);
    await expect(
      seedRows(d1, ab.a, "guides", [row({ id: "" })]),
    ).rejects.toThrow(RangeError);
    expect(await repoA.guides.byId("g-y")).toBeNull();
  });
});

describe("resolveEditorRole, the single audited exception", () => {
  it("returns roles only, normalized by email, never content", async () => {
    const roles = await resolveEditorRole(d1, "  ED@Example.org ");
    expect(roles.map((r) => [r.destinationSlug, r.role]).sort()).toEqual([
      ["cotijuba", "editor"],
      ["serra", "admin"],
    ]);
    for (const r of roles) {
      expect(Object.keys(r).sort()).toEqual([
        "destinationId",
        "destinationSlug",
        "role",
        "roleId",
      ]);
    }
    expect(JSON.stringify(roles)).not.toContain("seed-");
    const first = roles.find((r) => r.destinationSlug === "serra");
    const row = await forDestination(
      d1,
      first!.destinationId,
    ).destination.get();
    expect(row?.slug).toBe("serra");
  });
  it("an unknown email has no roles; a malformed one is rejected", async () => {
    expect(await resolveEditorRole(d1, "nobody@example.org")).toEqual([]);
    await expect(resolveEditorRole(d1, "")).rejects.toThrow(RangeError);
    await expect(resolveEditorRole(d1, "no-at-sign")).rejects.toThrow(
      RangeError,
    );
    await expect(resolveEditorRole(d1, 1 as never)).rejects.toThrow(RangeError);
  });
});

describe("input validation before any query", () => {
  let prepared = 0;
  let spyDb: typeof d1;
  let handle: DestinationId;
  // Handles are bound to the issuing db, so the handle is issued through the spy.
  beforeEach(async () => {
    spyDb = {
      prepare: (sql: string) => {
        prepared += 1;
        return d1.prepare(sql);
      },
      batch: (s: never[]) => d1.batch(s),
    } as never;
    handle = (await resolveDestination(spyDb, "cotijuba"))!;
    prepared = 0;
  });
  const bad: [string, (r: Repository) => Promise<unknown>][] = [
    ["limit NaN", (r) => r.places.list({ limit: NaN })],
    ["limit Infinity", (r) => r.places.list({ limit: Infinity })],
    ["limit 0", (r) => r.places.list({ limit: 0 })],
    ["limit 101", (r) => r.places.list({ limit: 101 })],
    ["limit 1.5", (r) => r.places.list({ limit: 1.5 })],
    ["offset -1", (r) => r.places.list({ offset: -1 })],
    ["offset NaN", (r) => r.guides.list({ offset: NaN })],
    ["status bogus", (r) => r.places.list({ status: "x" as never })],
    ["at NaN", (r) => r.tideObservations.covering("st", NaN)],
    ["at Infinity", (r) => r.tideObservations.covering("st", Infinity)],
    ["at negative", (r) => r.tideObservations.covering("st", -1)],
    ["at string", (r) => r.tideObservations.covering("st", "1" as never)],
    ["window from NaN", (r) => r.tideObservations.window(NaN, 5, 5)],
    ["window to Infinity", (r) => r.tideObservations.window(1, Infinity, 5)],
    ["window reversed", (r) => r.tideObservations.window(9, 1, 5)],
    ["window limit 0", (r) => r.tideObservations.window(1, 2, 0)],
    ["window limit 101", (r) => r.tideObservations.window(1, 2, 101)],
    ["coveringDay NaN", (r) => r.tideObservations.coveringDay(NaN, 5, 5, 5)],
    ["coveringDay reversed", (r) => r.tideObservations.coveringDay(9, 1, 9, 5)],
    [
      "coveringDay fetchedBy string",
      (r) => r.tideObservations.coveringDay(1, 2, "3" as never, 5),
    ],
    ["coveringDay limit 0", (r) => r.tideObservations.coveringDay(1, 2, 3, 0)],
    [
      "coveringDay limit 101",
      (r) => r.tideObservations.coveringDay(1, 2, 3, 101),
    ],
    ["endedBefore NaN", (r) => r.tideObservations.endedBefore(NaN)],
    ["endedBefore negative", (r) => r.tideObservations.endedBefore(-1)],
    ["empty slug", (r) => r.places.bySlug("")],
    ["object id", (r) => r.places.byId({} as never)],
    ["undefined id", (r) => r.media.byId(undefined as never)],
    ["huge id", (r) => r.trails.byId("x".repeat(500))],
  ];
  for (const [name, call] of bad) {
    it(name + " is rejected and no statement is prepared", async () => {
      const r = forDestination(spyDb, handle);
      await expect(call(r)).rejects.toThrow(RangeError);
      expect(prepared).toBe(0);
    });
  }
  it("valid paging reaches the database", async () => {
    const r = forDestination(spyDb, handle);
    expect(
      await r.places.list({ limit: 1, offset: 0, status: "published" }),
    ).toHaveLength(1);
    expect(await r.places.list({ status: "draft" })).toHaveLength(0);
    expect(prepared).toBeGreaterThan(0);
  });
});

describe("destination write path validates what CHECK cannot judge", () => {
  const base = {
    id: "dz",
    slug: "z",
    name: "Z",
    defaultLocale: "en" as const,
    timeZone: "America/Belem",
  };
  it("rejects an unknown element, a duplicate, and a missing default", async () => {
    await expect(
      seedDestination(d1, { ...base, locales: ["en", "xx"] as never }),
    ).rejects.toThrow();
    await expect(
      seedDestination(d1, { ...base, locales: ["en", "en"] }),
    ).rejects.toThrow();
    await expect(
      seedDestination(d1, { ...base, locales: ["pt-BR"] }),
    ).rejects.toThrow();
    expect(await resolveDestination(d1, "z")).toBeNull();
  });
  it("accepts a valid row", async () => {
    await seedDestination(d1, { ...base, locales: ["en", "pt-BR"] });
    expect(await resolveDestination(d1, "z")).not.toBeNull();
  });
});

describe("scoped queries never join without an explicit field object", () => {
  // raw() is answered through all(), whose rows are objects: a join that
  // selects whole tables can return two columns with one name, and the
  // positional mapping would shift silently. Every join in these files must
  // belong to a select with an explicit field object: the nearest .select(
  // before it opens with `{`.
  for (const file of [
    "repository.ts",
    "place-writes.ts",
    "media-writes.ts",
    "place-audit.ts",
  ]) {
    it(file, () => {
      const source = readFileSync(join(import.meta.dirname, file), "utf8");
      const joins = [
        ...source.matchAll(/\.(?:inner|left|right|full)Join\s*\(/g),
      ];
      // repository.ts has the one known join (roleRows): the scan is not
      // vacuous there.
      if (file === "repository.ts") expect(joins.length).toBeGreaterThan(0);
      for (const join of joins) {
        const at = join.index ?? 0;
        const select = source.slice(0, at).lastIndexOf(".select(");
        expect(select, `${file}: a join before any select`).toBeGreaterThan(-1);
        const next = source.slice(select + ".select(".length).trimStart();
        expect(
          next.startsWith("{"),
          `${file}: the join at offset ${at} is not under an explicit field object`,
        ).toBe(true);
      }
    });
  }
});

describe("createRepositoryContext", () => {
  it("exposes the entry points, never the binding", async () => {
    const ctx = createRepositoryContext({ DB: d1 });
    expect(Object.keys(ctx).sort()).toEqual([
      "flushMeter",
      "forDestination",
      "resolveDestination",
      "resolveEditorRole",
      "resolveEditorRoleFor",
      "startMeter",
    ]);
    const h = await ctx.resolveDestination("cotijuba");
    expect((await ctx.forDestination(h!).destination.get())?.id).toBe("d-a");
    expect(await ctx.resolveEditorRole("ed@example.org")).toHaveLength(2);
    expect(JSON.stringify(Object.values(ctx))).not.toContain("prepare");
  });
  it("fails closed without a usable binding", () => {
    expect(() => createRepositoryContext({})).toThrow(/DB/);
    expect(() => createRepositoryContext({ DB: {} as never })).toThrow(/DB/);
    expect(() => createRepositoryContext(undefined as never)).toThrow(/DB/);
  });
});

describe("parity cases on the stand-in", () => {
  it("the case set is the one parity runs", () => {
    expect(repositoryParityCases.map((c) => c.name)).toEqual(parityCaseNames);
  });
  for (const c of repositoryParityCases) {
    it(c.name, async () => {
      await c.run(createTestD1());
    });
  }
});
