// GET /v1/destinations/:slug/boats/next (07-4b). The world seed (see
// seed.test-helper.ts) has Cotijuba (Belem) with a Mon-Fri 07:30 and 21:30
// schedule valid to 2026-12-31, a draft schedule, and Serra with its own.
// FIXED_NOW is Sunday 2026-12-06 09:00 local. Time comes only from the
// injected clock: the route has no way to be told another instant.
import { boatResponseSchema } from "@guia-la/contracts";
import { seedDestination, seedRows } from "@guia-la/db/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as boats from "../src/boats";
import { nextLocalDateChange } from "../src/boats";
import { FIXED_NOW, world } from "./seed.test-helper";

// JSON.parse is typed loosely on purpose: bodies are asserted field by field.
type Body = ReturnType<typeof JSON.parse>;
const BASE = "/v1/destinations/cotijuba/boats/next";

/** A request answered while the injected clock reads `iso`. */
const getAt = async (iso: string, path = BASE) => {
  const w = await world({ now: () => new Date(iso) });
  const res = await w.get(path);
  return { res, body: (await res.json()) as Body };
};
const get = async (path: string) => {
  const w = await world();
  const res = await w.get(path);
  return { res, body: (await res.json()) as Body };
};
const maxAge = (res: Response) =>
  Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1]);

describe("boats/next", () => {
  it("uses the injected clock and returns the contract", async () => {
    const { res, body } = await get(BASE);
    expect(res.status).toBe(200);
    const parsed = boatResponseSchema.parse(body);
    expect(parsed.data.data_available).toBe(true);
    if (!parsed.data.data_available) throw new Error("unreachable");
    expect(parsed.data.timezone).toBe("America/Belem");
    expect(parsed.data.local_date).toBe("2026-12-06");
    // Sunday: the boat does not run; Monday 07:30 local is 10:30Z.
    expect(parsed.data.departures[0]).toMatchObject({
      schedule_id: "ba-1",
      departs_at: "2026-12-07T10:30:00.000Z",
      local_date: "2026-12-07",
      local_time: "07:30",
      day: "tomorrow",
    });
    expect(parsed.meta.destination).toBe("cotijuba");
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
    expect(body.meta.generated_at).toBe(FIXED_NOW.toISOString());
  });

  it("another clock gives another local day", async () => {
    const { body } = await getAt("2026-12-07T02:30:00Z", BASE + "?limit=1");
    // 02:30Z on a UTC Monday is Sunday 23:30 in Belem.
    expect(body.data.local_date).toBe("2026-12-06");
    expect(body.data.departures[0].local_date).toBe("2026-12-07");
    expect(body.data.departures[0].day).toBe("tomorrow");
  });

  it("21:30 local on 31 Dec is that local day, not 1 Jan", async () => {
    const { body } = await getAt("2027-01-01T00:30:00Z", BASE + "?limit=1");
    expect(body.data.local_date).toBe("2026-12-31");
    expect(body.data.departures[0]).toMatchObject({
      departs_at: "2027-01-01T00:30:00.000Z",
      local_date: "2026-12-31",
      local_time: "21:30",
      day: "today",
    });
  });

  it("limit caps the list", async () => {
    const { body } = await get(BASE + "?limit=3");
    expect(body.data.departures).toHaveLength(3);
  });

  it("valid_until is the end of the local day and max-age never passes it", async () => {
    // Monday 23:59:30 local: 30 s left; the next boat is Tuesday.
    const { res, body } = await getAt("2026-12-08T02:59:30Z");
    expect(body.meta.valid_until).toBe("2026-12-08T03:00:00.000Z");
    expect(maxAge(res)).toBe(30);
    expect(body.meta.cache).toBe("public-short");
  });

  it("a Santiago fall-back at local midnight never caches past the first date change", async () => {
    // Chile, 2025: at 6 Apr 00:00 (-03) the clock goes back to 5 Apr 23:00
    // (-04), so the local day ends at 04:00Z while the date may first differ
    // at the offset change, 03:00Z. The cache deadline must not pass that.
    const now = new Date("2025-04-06T02:00:00Z"); // 5 Apr 23:00 local
    const w = await world({ now: () => now });
    const santiago = await seedDestination(w.stand, {
      id: "d-cl",
      slug: "santiago",
      name: "SEED-CL destination",
      defaultLocale: "en",
      locales: ["en"],
      timeZone: "America/Santiago",
    });
    await seedRows(w.stand, santiago, "boatSchedules", [
      {
        id: "scl-1",
        routeFrom: "SEED-CL pier",
        routeTo: "SEED-CL island",
        operator: "SEED-CL op",
        daysOfWeek: 127,
        departures: ["07:30"],
        exceptions: [],
        validFrom: "2025-01-01",
        validUntil: "2025-12-31",
        source: "seed-CL",
        sourceUrl: "https://example.invalid/CL",
        checkedAt: new Date("2025-01-01T00:00:00Z"),
        license: "CC-BY-4.0",
        status: "published",
      },
    ]);
    const res = await w.get("/v1/destinations/santiago/boats/next");
    const body = (await res.json()) as Body;
    expect(body.data.data_available).toBe(true);
    expect(body.data.departures[0].departs_at).toBe("2025-04-06T11:30:00.000Z");
    const firstChange = nextLocalDateChange(now, "America/Santiago");
    expect(firstChange.toISOString()).toBe("2025-04-06T03:00:00.000Z");
    expect(Date.parse(body.meta.valid_until)).toBeLessThanOrEqual(
      firstChange.getTime(),
    );
    expect(body.meta.valid_until).toBe("2025-04-06T03:00:00.000Z");
  });

  it("valid_until is the first departure when it comes sooner", async () => {
    const { res, body } = await getAt("2026-12-08T00:29:40Z");
    expect(body.data.departures[0].departs_at).toBe("2026-12-08T00:30:00.000Z");
    expect(body.meta.valid_until).toBe("2026-12-08T00:30:00.000Z");
    expect(maxAge(res)).toBe(20);
  });

  it("with no time left the answer is no-store", async () => {
    const { res } = await getAt("2026-12-08T02:59:59.999Z");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("expired schedules: honest unavailable, short TTL, no departures", async () => {
    const { res, body } = await getAt("2027-03-01T12:00:00Z");
    expect(res.status).toBe(200);
    const parsed = boatResponseSchema.parse(body);
    expect(parsed.data).toMatchObject({
      data_available: false,
      reason: "schedule_expired",
      valid_until: "2026-12-31",
      departures: [],
    });
    expect(maxAge(res)).toBeLessThanOrEqual(15);
    expect(JSON.stringify(body)).not.toContain("07:30");
  });

  it("the last valid day after the last boat is expired, not an empty list", async () => {
    // Thursday 31 Dec, 22:00 local (01:00Z on 1 Jan): the 21:30 boat has left.
    const { body } = await getAt("2027-01-01T01:00:00Z");
    expect(body.data).toMatchObject({
      data_available: false,
      reason: "schedule_expired",
      valid_until: "2026-12-31",
    });
  });

  it("a destination with no schedules is an empty list, available", async () => {
    const w = await world();
    const res = await w.get("/v1/destinations/vazio/boats/next");
    expect(res.status).toBe(200);
    const body = boatResponseSchema.parse(await res.json());
    expect(body.data).toMatchObject({
      data_available: true,
      departures: [],
      next_service_date: null,
    });
  });

  it("drafts are not listed", async () => {
    const { body } = await get(BASE + "?limit=20");
    expect(JSON.stringify(body)).not.toMatch(/DRAFT|ba-draft/);
  });

  it("Serra reads its own zone and schedule", async () => {
    const { body } = await get("/v1/destinations/serra/boats/next?limit=1");
    expect(body.data.timezone).toBe("America/Sao_Paulo");
    expect(JSON.stringify(body)).toContain("SEED-B");
    expect(JSON.stringify(body)).not.toContain("SEED-A");
  });

  it.each([
    // The instant is never a query parameter: at= is an unknown key.
    "?at=2026-12-31T21:30:00-03:00",
    "?at=2027-01-01T00:30:00Z",
    "?at=275760-09-13T00:00:00Z",
    "?at=",
    "?at=yesterday",
    "?limit=0",
    "?limit=21",
    "?limit=abc",
    "?limit=1&limit=2",
    "?foo=1",
    "?__proto__=1",
  ])("bad query %s is 400 no-store", async (q) => {
    const { res, body } = await get(BASE + q);
    expect(res.status).toBe(400);
    expect(body.error.code).toBe("bad_request");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("limit is read strictly, so it is part of the cache key's meaning", async () => {
    const one = (await get(BASE + "?limit=1")).body;
    const two = (await get(BASE + "?limit=2")).body;
    expect(one.data.departures).toHaveLength(1);
    expect(two.data.departures).toHaveLength(2);
  });

  it("unknown destination and another destination's id are 404", async () => {
    for (const slug of ["nowhere", "d-a", "d-b"]) {
      const { res } = await get("/v1/destinations/" + slug + "/boats/next");
      expect(res.status, slug).toBe(404);
    }
  });

  it("a credentialed request is never public", async () => {
    const w = await world();
    const res = await w.get(BASE, { headers: { cookie: "a=b" } });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });
});

describe("freshness is measured at response time, after the reads", () => {
  it("answers for the instant after a slow read, and caps max-age by it", async () => {
    // Sunday 23:59:30 local; the read takes 40 s: it is 00:00:10 on Monday.
    let t = Date.parse("2026-12-07T02:59:30Z");
    const w = await world({
      now: () => new Date(t),
      onBoatRead: () => {
        t += 40_000;
      },
    });
    const res = await w.get(BASE + "?limit=1");
    const body = (await res.json()) as Body;
    expect(body.meta.generated_at).toBe("2026-12-07T03:00:10.000Z");
    expect(body.data.local_date).toBe("2026-12-07");
    const left =
      (Date.parse(body.meta.valid_until) - Date.parse(body.meta.generated_at)) /
      1000;
    expect(left).toBeGreaterThan(0);
    expect(maxAge(res)).toBeLessThanOrEqual(left);
  });

  it("no-store when the reads used up the time left", async () => {
    // 20 s before the 21:30 boat; the read takes 20 s, so it leaves now.
    let t = Date.parse("2026-12-08T00:29:40Z");
    const w = await world({
      now: () => new Date(t),
      onBoatRead: () => {
        t += 20_000;
      },
    });
    const res = await w.get(BASE + "?limit=1");
    const body = (await res.json()) as Body;
    expect(body.meta.generated_at).toBe("2026-12-08T00:30:00.000Z");
    expect(body.meta.valid_until).toBe("2026-12-08T00:30:00.000Z");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("over the row cap, no departures are computed (07-4b senior)", () => {
  afterEach(() => vi.restoreAllMocks());
  it("1001 schedules answer schedule_invalid without converting any", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const w = await world({ now: () => FIXED_NOW });
    const dest = await seedDestination(w.stand, {
      id: "d-o",
      slug: "denso",
      name: "Denso",
      defaultLocale: "en",
      locales: ["en"],
      timeZone: "America/Belem",
    });
    await seedRows(
      w.stand,
      dest,
      "boatSchedules",
      Array.from({ length: 1001 }, (_v, i) => ({
        id: "o" + String(i).padStart(5, "0"),
        routeFrom: "from-" + i,
        routeTo: "to",
        operator: "op",
        daysOfWeek: 127,
        departures: ["10:00"],
        exceptions: [],
        validFrom: "2026-01-01",
        validUntil: "2026-12-31",
        source: "seed",
        sourceUrl: "https://example.invalid/o",
        checkedAt: new Date("2026-11-01T00:00:00.000Z"),
        license: "CC-BY-4.0",
        status: "published" as const,
      })),
    );
    const spy = vi.spyOn(boats, "nextDepartures");
    const res = await w.get("/v1/destinations/denso/boats/next");
    const calls = spy.mock.calls.length;
    spy.mockRestore();
    const body = (await res.json()) as Body;
    expect(body.data.reason).toBe("schedule_invalid");
    // Never compute a listing from the first 1000 rows of an over-cap table.
    expect(calls).toBe(0);
  }, 60_000);
});

describe("the schedule row cap fails closed", () => {
  afterEach(() => vi.restoreAllMocks());
  const CAP = 1000;

  async function crowded() {
    const w = await world({ now: () => FIXED_NOW });
    const dest = await seedDestination(w.stand, {
      id: "d-c",
      slug: "cheio",
      name: "Cheio",
      defaultLocale: "en",
      locales: ["en"],
      timeZone: "America/Belem",
    });
    const row = (id: string, i: number, over: Record<string, unknown>) => ({
      id,
      routeFrom: "from-" + i,
      routeTo: "to",
      operator: "op",
      daysOfWeek: 127,
      departures: ["10:00"],
      exceptions: [],
      validFrom: "2024-01-01",
      validUntil: "2024-12-31",
      source: "seed",
      sourceUrl: "https://example.invalid/c",
      checkedAt: new Date("2026-11-01T00:00:00.000Z"),
      license: "CC-BY-4.0",
      status: "published" as const,
      ...over,
    });
    const expired = (from: number, to: number) =>
      Array.from({ length: to - from }, (_v, k) =>
        row("x" + String(from + k).padStart(5, "0"), from + k, {}),
      );
    return { w, dest, row, expired };
  }

  it("exactly the cap is answered; one more is schedule_invalid", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { w, dest, row, expired } = await crowded();
    // 999 expired rows then one live row sorted last: 1000 rows, all read.
    await seedRows(w.stand, dest, "boatSchedules", [
      ...expired(0, CAP - 1),
      row("zlive", CAP, { validFrom: "2026-01-01", validUntil: "2026-12-31" }),
    ]);
    const ok = (await (
      await w.get("/v1/destinations/cheio/boats/next")
    ).json()) as Body;
    expect(ok.data.data_available).toBe(true);
    expect(ok.data.departures.length).toBeGreaterThan(0);

    // One more row passes the cap: never answer from the first 1000.
    await seedRows(w.stand, dest, "boatSchedules", [expired(CAP, CAP + 1)[0]!]);
    const res = await w.get("/v1/destinations/cheio/boats/next");
    const body = (await res.json()) as Body;
    expect(body.data).toMatchObject({
      data_available: false,
      reason: "schedule_invalid",
      departures: [],
    });
    expect(maxAge(res)).toBeLessThanOrEqual(15);
    expect(spy).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ category: "truncated" }),
    );
  }, 60_000);
});
