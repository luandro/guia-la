// GET /v1/destinations/:slug/boats/routes/:routeId (08-3a). The world seed
// has Cotijuba (Belem) with a Mon-Fri 07:30/21:30 route valid to 2026-12-31
// and a draft on another route, and Serra with its own. FIXED_NOW is Sunday
// 2026-12-06 09:00 local.
import { boatRouteResponseSchema } from "@guia-la/contracts";
import { describe, expect, it } from "vitest";

import { routeIdOf } from "../src/boat-schedules";
import { world } from "./seed.test-helper";

// JSON.parse is typed loosely on purpose: bodies are asserted field by field.
type Body = ReturnType<typeof JSON.parse>;
const routeA = () => routeIdOf("SEED-A pier", "SEED-A island");
const path = (slug: string, id: string) =>
  "/v1/destinations/" + slug + "/boats/routes/" + id;

const getAt = async (p: string, iso?: string) => {
  const w = await world(iso === undefined ? {} : { now: () => new Date(iso) });
  const res = await w.get(p);
  return { res, body: (await res.json()) as Body };
};
const maxAge = (res: Response) =>
  Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1]);

describe("boats/routes/:routeId", () => {
  it("returns the route, its schedule with provenance and seven days", async () => {
    const { res, body } = await getAt(path("cotijuba", await routeA()));
    expect(res.status).toBe(200);
    const parsed = boatRouteResponseSchema.parse(body);
    if (!parsed.data.data_available) throw new Error("unreachable");
    expect(parsed.data).toMatchObject({
      timezone: "America/Belem",
      local_date: "2026-12-06",
      route: {
        route_id: await routeA(),
        route_from: "SEED-A pier",
        route_to: "SEED-A island",
      },
    });
    expect(parsed.data.schedules.map((s) => [s.schedule_id, s.source])).toEqual(
      [["ba-1", "seed-A"]],
    );
    expect(parsed.data.days).toHaveLength(7);
    expect(parsed.data.days[0]).toMatchObject({
      local_date: "2026-12-06",
      weekday: "sun",
      day: "today",
      departures: [],
    });
    expect(parsed.data.days[1]!.departures[0]).toMatchObject({
      schedule_id: "ba-1",
      local_time: "07:30",
      departs_at: "2026-12-07T10:30:00.000Z",
      departed: false,
    });
    expect(parsed.meta.destination).toBe("cotijuba");
  });

  it("expires at the next boat still to come today", async () => {
    // Monday 12:00 local: 21:30 local is 00:30Z on Tuesday.
    const { res, body } = await getAt(
      path("cotijuba", await routeA()),
      "2026-12-07T15:00:00Z",
    );
    expect(body.meta.valid_until).toBe("2026-12-08T00:30:00.000Z");
    expect(maxAge(res)).toBeLessThanOrEqual(9.5 * 3600);
    expect(body.data.days[0].departures[0]).toMatchObject({
      local_time: "07:30",
      departed: true,
    });
  });

  it("every schedule expired: honest unavailable with the route, short TTL", async () => {
    const { res, body } = await getAt(
      path("cotijuba", await routeA()),
      "2027-03-01T12:00:00Z",
    );
    expect(res.status).toBe(200);
    const parsed = boatRouteResponseSchema.parse(body);
    expect(parsed.data).toMatchObject({
      data_available: false,
      reason: "schedule_expired",
      valid_until: "2026-12-31",
      route: { route_from: "SEED-A pier" },
    });
    expect(maxAge(res)).toBeLessThanOrEqual(15);
    expect(JSON.stringify(body)).not.toContain("07:30");
  });

  it("an unknown, draft-only or foreign route is 404", async () => {
    const ids = [
      "r-0000000000000000",
      await routeIdOf("SEED-A DRAFT pier", "SEED-A island"),
      await routeIdOf("SEED-B pier", "SEED-B island"),
    ];
    for (const id of ids) {
      const { res, body } = await getAt(path("cotijuba", id));
      expect(res.status, id).toBe(404);
      expect(body.error.code).toBe("not_found");
    }
    // Serra serves its own route.
    const serra = await getAt(path("serra", ids[2]!));
    expect(serra.res.status).toBe(200);
    expect(JSON.stringify(serra.body)).not.toMatch(/SEED-A|seed-A/);
  });

  it("the seeded route id other suites hardcode is this derivation", async () => {
    expect(await routeA()).toBe("r-3306191e662d0acf");
  });

  it("an unknown destination is 404", async () => {
    const { res } = await getAt(path("nowhere", await routeA()));
    expect(res.status).toBe(404);
  });

  it.each(["x", "r-0123", "R-0000000000000000", "r-000000000000000g"])(
    "a malformed route id %s is 400",
    async (id) => {
      const { res, body } = await getAt(path("cotijuba", id));
      expect(res.status).toBe(400);
      expect(body.error.code).toBe("bad_request");
    },
  );

  it.each(["?days=14", "?at=2026-12-31", "?__proto__=1"])(
    "bad query %s is 400 no-store",
    async (q) => {
      const { res } = await getAt(path("cotijuba", await routeA()) + q);
      expect(res.status).toBe(400);
      expect(res.headers.get("cache-control")).toBe("no-store");
    },
  );
});
