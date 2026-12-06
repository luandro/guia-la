import { createTestD1 } from "@guia-la/testing/d1";
import { beforeEach, describe, expect, it } from "vitest";

import { abIds, AB_NOW, seedAB } from "./ab-fixture.test-helper";
import { createRepositoryContext } from "./context";
import { resolveDestination } from "./destination-id";
import type { DestinationId } from "./destination-id";
import * as api from "./index";
import { applyMigrations } from "./migrate";
import {
  parityCaseNames,
  repositoryParityCases,
} from "./parity-cases.test-helper";
import { forDestination, resolveEditorRole } from "./repository";
import type { Repository } from "./repository";
import { seedDestination } from "./test-support";

let d1: ReturnType<typeof createTestD1>;
let ab: Record<"a" | "b", DestinationId>;
let repoA: Repository;
let repoB: Repository;

beforeEach(async () => {
  d1 = createTestD1();
  await applyMigrations(d1);
  ab = await seedAB(d1);
  repoA = forDestination(d1, ab.a);
  repoB = forDestination(d1, ab.b);
});

type Ids = ReturnType<typeof abIds>;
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
  "media.byId": [(r, i) => r.media.byId(i.media), true],
  "media.forPlace": [(r, i) => r.media.forPlace(i.place), true],
  "boatSchedules.list": [(r) => r.boatSchedules.list(), false],
  "boatSchedules.byId": [(r, i) => r.boatSchedules.byId(i.boat), true],
  "tideObservations.covering": [
    (r) => r.tideObservations.covering("st", AB_NOW + 1),
    false,
  ],
  "tideObservations.latest": [(r) => r.tideObservations.latest("st"), false],
  "tideFetchStatus.list": [(r) => r.tideFetchStatus.list(), false],
  "tideFetchStatus.bySource": [
    (r) => r.tideFetchStatus.bySource("prov"),
    false,
  ],
  "localServices.list": [(r) => r.localServices.list(), false],
  "localServices.bySlug": [(r) => r.localServices.bySlug("boatman"), false],
  "localServices.byId": [(r, i) => r.localServices.byId(i.service), true],
  "guides.list": [(r) => r.guides.list(), false],
  "guides.bySlug": [(r) => r.guides.bySlug("intro"), false],
  "guides.byId": [(r, i) => r.guides.byId(i.guide), true],
  "trails.list": [(r) => r.trails.list(), false],
  "trails.bySlug": [(r) => r.trails.bySlug("loop"), false],
  "trails.byId": [(r, i) => r.trails.byId(i.trail), true],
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
      "createRepositoryContext",
      "forDestination",
      "resolveDestination",
      "resolveEditorRole",
    ]);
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
  const spy = (): typeof d1 =>
    ({
      prepare: (sql: string) => {
        prepared += 1;
        return d1.prepare(sql);
      },
      batch: (s: never[]) => d1.batch(s),
    }) as never;
  beforeEach(() => {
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
    ["empty slug", (r) => r.places.bySlug("")],
    ["object id", (r) => r.places.byId({} as never)],
    ["undefined id", (r) => r.media.byId(undefined as never)],
    ["huge id", (r) => r.trails.byId("x".repeat(500))],
  ];
  for (const [name, call] of bad) {
    it(name + " is rejected and no statement is prepared", async () => {
      const r = forDestination(spy(), ab.a);
      await expect(call(r)).rejects.toThrow(RangeError);
      expect(prepared).toBe(0);
    });
  }
  it("valid paging reaches the database", async () => {
    const r = forDestination(spy(), ab.a);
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

describe("createRepositoryContext", () => {
  it("exposes the entry points, never the binding", async () => {
    const ctx = createRepositoryContext({ DB: d1 });
    expect(Object.keys(ctx).sort()).toEqual([
      "forDestination",
      "resolveDestination",
      "resolveEditorRole",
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
