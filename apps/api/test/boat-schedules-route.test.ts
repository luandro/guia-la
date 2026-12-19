// GET /v1/destinations/:slug/boats/schedules (08-3a). The world seed has
// Cotijuba (Belem) with a Mon-Fri 07:30/21:30 schedule valid to 2026-12-31 and
// a draft, and Serra with its own. FIXED_NOW is Sunday 2026-12-06 09:00 local.
import { boatScheduleListResponseSchema } from "@guia-la/contracts";
import { seedRows } from "@guia-la/db/test-support";
import { describe, expect, it, vi } from "vitest";

import { routeIdOf } from "../src/boat-schedules";
import { FIXED_NOW, world } from "./seed.test-helper";

// JSON.parse is typed loosely on purpose: bodies are asserted field by field.
type Body = ReturnType<typeof JSON.parse>;
const BASE = "/v1/destinations/cotijuba/boats/schedules";

const getAt = async (iso: string | null, path = BASE) => {
  const w = await world(iso === null ? {} : { now: () => new Date(iso) });
  const res = await w.get(path);
  return { res, body: (await res.json()) as Body };
};
const maxAge = (res: Response) =>
  Number(/max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "")?.[1]);

describe("boats/schedules", () => {
  it("lists the published route with its schedule and provenance", async () => {
    const { res, body } = await getAt(null);
    expect(res.status).toBe(200);
    const parsed = boatScheduleListResponseSchema.parse(body);
    if (!parsed.data.data_available) throw new Error("unreachable");
    expect(parsed.data.timezone).toBe("America/Belem");
    expect(parsed.data.local_date).toBe("2026-12-06");
    expect(parsed.data.routes).toHaveLength(1);
    const route = parsed.data.routes[0]!;
    expect(route).toMatchObject({
      route_id: await routeIdOf("SEED-A pier", "SEED-A island"),
      route_from: "SEED-A pier",
      route_to: "SEED-A island",
    });
    expect(route.schedules).toEqual([
      {
        schedule_id: "ba-1",
        operator: "SEED-A op",
        days: ["mon", "tue", "wed", "thu", "fri"],
        departures: ["07:30", "21:30"],
        valid_from: "2026-01-05",
        valid_until: "2026-12-31",
        validity: "current",
        exceptions: [],
        source: "seed-A",
        source_url: "https://example.invalid/A",
        checked_at: "2026-11-01T00:00:00.000Z",
        license: "CC-BY-4.0",
      },
    ]);
    expect(parsed.meta.destination).toBe("cotijuba");
    expect(body.meta.generated_at).toBe(FIXED_NOW.toISOString());
  });

  it("drafts and other destinations' schedules are not listed", async () => {
    const a = (await getAt(null)).body;
    expect(JSON.stringify(a)).not.toMatch(/DRAFT|ba-draft|SEED-B/);
    const b = (await getAt(null, "/v1/destinations/serra/boats/schedules"))
      .body;
    expect(b.data.timezone).toBe("America/Sao_Paulo");
    expect(JSON.stringify(b)).toContain("SEED-B");
    expect(JSON.stringify(b)).not.toContain("SEED-A");
  });

  it("valid_until is the next local date change and max-age never passes it", async () => {
    // Sunday 23:59:30 local: 30 s left in the local day.
    const { res, body } = await getAt("2026-12-07T02:59:30Z");
    expect(body.meta.valid_until).toBe("2026-12-07T03:00:00.000Z");
    expect(maxAge(res)).toBeLessThanOrEqual(30);
  });

  it("every schedule expired: honest unavailable, short TTL, no routes", async () => {
    const { res, body } = await getAt("2027-03-01T12:00:00Z");
    const parsed = boatScheduleListResponseSchema.parse(body);
    expect(parsed.data).toEqual({
      data_available: false,
      reason: "schedule_expired",
      timezone: "America/Belem",
      local_date: "2027-03-01",
      valid_until: "2026-12-31",
    });
    expect(maxAge(res)).toBeLessThanOrEqual(15);
  });

  it("a destination with no schedules is an empty list, available", async () => {
    const { res, body } = await getAt(
      null,
      "/v1/destinations/vazio/boats/schedules",
    );
    expect(res.status).toBe(200);
    expect(boatScheduleListResponseSchema.parse(body).data).toMatchObject({
      data_available: true,
      routes: [],
    });
  });

  it("a malformed row is dropped and logged; good rows are still listed", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const w = await world();
    await seedRows(w.stand, w.b, "boatSchedules", [
      {
        id: "bb-bad",
        routeFrom: "SEED-B bad pier",
        routeTo: "SEED-B bad island",
        operator: "SEED-B op",
        daysOfWeek: 1,
        departures: ["25:99"],
        exceptions: [],
        validFrom: "2026-01-05",
        validUntil: "2026-12-31",
        source: "seed-B",
        sourceUrl: "https://example.invalid/B",
        checkedAt: new Date("2026-11-01T00:00:00Z"),
        license: "CC-BY-4.0",
        status: "published",
      },
    ]);
    // Serra now has one good and one bad row: the good one is still listed.
    const mixed = (await (
      await w.get("/v1/destinations/serra/boats/schedules")
    ).json()) as Body;
    expect(mixed.data.data_available).toBe(true);
    expect(JSON.stringify(mixed)).not.toContain("bb-bad");
    expect(spy).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ category: "contract_violation" }),
    );
    spy.mockRestore();
  });

  it.each(["?limit=1", "?at=2026-12-31", "?provenance=1", "?__proto__=1"])(
    "bad query %s is 400 no-store",
    async (q) => {
      const { res, body } = await getAt(null, BASE + q);
      expect(res.status).toBe(400);
      expect(body.error.code).toBe("bad_request");
      expect(res.headers.get("cache-control")).toBe("no-store");
    },
  );

  it("unknown destination and another destination's id are 404", async () => {
    for (const slug of ["nowhere", "d-a", "d-b"]) {
      const { res } = await getAt(
        null,
        "/v1/destinations/" + slug + "/boats/schedules",
      );
      expect(res.status, slug).toBe(404);
    }
  });
});
