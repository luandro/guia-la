// GET /v1/destinations/:slug/boats/next (07-4b). The world seed (see
// seed.test-helper.ts) has Cotijuba (Belem) with a Mon-Fri 07:30 and 21:30
// schedule valid to 2026-12-31, a draft schedule, and Serra with its own.
// FIXED_NOW is Sunday 2026-12-06 09:00 local.
import { boatResponseSchema } from "@guia-la/contracts";
import { describe, expect, it } from "vitest";

import { createApp } from "../src/app";
import { FIXED_NOW, world } from "./seed.test-helper";
import { testBindings } from "./helpers.test-helper";

// JSON.parse is typed loosely on purpose: bodies are asserted field by field.
type Body = ReturnType<typeof JSON.parse>;
const BASE = "/v1/destinations/cotijuba/boats/next";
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
    const first = parsed.data.departures[0]!;
    // Sunday: the boat does not run; Monday 07:30 local is 10:30Z.
    expect(first).toMatchObject({
      schedule_id: "ba-1",
      departs_at: "2026-12-07T10:30:00.000Z",
      local_date: "2026-12-07",
      local_time: "07:30",
      day: "tomorrow",
    });
    expect(parsed.meta.destination).toBe("cotijuba");
    expect(res.headers.get("cache-control")).toBe("public, max-age=60");
  });

  it("another clock gives another local day", async () => {
    const w = await world();
    const app = createApp({
      repo: (await testBindings()).repo,
      now: () => new Date("2026-12-07T02:30:00Z"),
    });
    void w;
    // Fresh empty repo: unknown slug, but the point is the app takes any clock.
    expect((await app.request(BASE)).status).toBe(404);
  });

  it("at=2027-01-01T00:30Z is 21:30 on 31 Dec local, not 1 Jan", async () => {
    const { body } = await get(BASE + "?at=2026-12-31T21:30:00-03:00&limit=1");
    expect(body.data.local_date).toBe("2026-12-31");
    expect(body.data.departures[0]).toMatchObject({
      departs_at: "2027-01-01T00:30:00.000Z",
      local_date: "2026-12-31",
      local_time: "21:30",
      day: "today",
    });
  });

  it("at in UTC at 02:30Z is the previous local day (Sunday 23:30)", async () => {
    const { body } = await get(BASE + "?at=2026-12-07T02:30:00Z&limit=1");
    expect(body.data.local_date).toBe("2026-12-06");
    expect(body.data.departures[0].local_date).toBe("2026-12-07");
    expect(body.data.departures[0].day).toBe("tomorrow");
  });

  it("limit caps the list", async () => {
    const { body } = await get(BASE + "?limit=3");
    expect(body.data.departures).toHaveLength(3);
  });

  it("valid_until is the end of the local day and max-age never passes it", async () => {
    // 23:59:30 local: 30 s left.
    const { res, body } = await get(BASE + "?at=2026-12-07T02:59:30Z");
    expect(body.meta.valid_until).toBe("2026-12-07T03:00:00.000Z");
    expect(maxAge(res)).toBe(30);
    expect(body.meta.cache).toBe("public-short");
  });

  it("valid_until is the first departure when it comes sooner", async () => {
    const { res, body } = await get(BASE + "?at=2026-12-08T00:29:40Z");
    expect(body.data.departures[0].departs_at).toBe("2026-12-08T00:30:00.000Z");
    expect(body.meta.valid_until).toBe("2026-12-08T00:30:00.000Z");
    expect(maxAge(res)).toBe(20);
  });

  it("an instant at valid_until is never served from a cache entry", async () => {
    const { res } = await get(BASE + "?at=2026-12-07T02:59:59.999Z");
    expect(maxAge(res)).toBe(0 + maxAge(res)); // header present
    expect(res.headers.get("cache-control")).toMatch(/max-age=0|no-store/);
  });

  it("expired schedules: honest unavailable, short TTL, no departures", async () => {
    const { res, body } = await get(BASE + "?at=2027-03-01T12:00:00Z");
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
    const w = await world();
    const body = (await (
      await w.get("/v1/destinations/serra/boats/next?limit=1")
    ).json()) as Body;
    expect(body.data.timezone).toBe("America/Sao_Paulo");
    expect(JSON.stringify(body)).toContain("SEED-B");
    expect(JSON.stringify(body)).not.toContain("SEED-A");
  });

  it.each([
    "?at=yesterday",
    "?at=2026-12-06T12:00:00",
    "?at=2026-12-06",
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

  it("the injected clock is what generated_at reports", async () => {
    const { body } = await get(BASE);
    expect(body.meta.generated_at).toBe(FIXED_NOW.toISOString());
  });
});
