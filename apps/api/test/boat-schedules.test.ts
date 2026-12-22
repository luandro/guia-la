// Pure schedule-list projection (08-3a). No database and no clock: the
// caller passes the parsed schedules, their provenance and the local date.
import { boatScheduleListDataSchema } from "@guia-la/contracts";
import { describe, expect, it } from "vitest";

import { routeIdOf, scheduleList } from "../src/boat-schedules";
import type { Provenance } from "../src/boat-schedules";
import type { Schedule } from "../src/boats";

const PROV: Provenance = {
  source: "seed",
  source_url: "https://example.invalid/seed",
  checked_at: "2026-11-01T00:00:00.000Z",
  license: "CC-BY-4.0",
};
const sched = (id: string, over: Partial<Schedule> = {}): Schedule => ({
  id,
  routeFrom: "Pier",
  routeTo: "Island",
  operator: "Op",
  daysOfWeek: 31,
  departures: ["07:30", "21:30"],
  exceptions: [],
  validFrom: "2026-01-05",
  validUntil: "2026-12-31",
  ...over,
});
const provFor = (...ids: string[]) =>
  new Map(ids.map((id) => [id, { ...PROV, source: "seed-" + id }]));

describe("routeIdOf", () => {
  it("is r- and 16 lowercase hex digits, stable for the same endpoints", async () => {
    const a = await routeIdOf("Pier", "Island");
    expect(a).toMatch(/^r-[0-9a-f]{16}$/);
    expect(await routeIdOf("Pier", "Island")).toBe(a);
  });

  it("depends on direction and on the exact names", async () => {
    const ids = new Set([
      await routeIdOf("Pier", "Island"),
      await routeIdOf("Island", "Pier"),
      await routeIdOf("Pier ", "Island"),
      // Joining with a separator keeps "ab"+"c" apart from "a"+"bc".
      await routeIdOf("ab", "c"),
      await routeIdOf("a", "bc"),
    ]);
    expect(ids.size).toBe(5);
  });
});

describe("scheduleList", () => {
  it("groups schedules by route with provenance, days and validity", async () => {
    const data = await scheduleList(
      [
        sched("weekday"),
        sched("weekend", { daysOfWeek: 96, departures: ["08:00"] }),
        sched("back", { routeFrom: "Island", routeTo: "Pier" }),
      ],
      provFor("weekday", "weekend", "back"),
      "2026-12-06",
    );
    // The route adds the zone; the projection is zone-free.
    const wire = { ...data, timezone: "America/Belem" };
    expect(boatScheduleListDataSchema.parse(wire)).toEqual(wire);
    if (!data.data_available) throw new Error("unreachable");
    expect(data.routes.map((r) => [r.route_from, r.route_to])).toEqual([
      ["Island", "Pier"],
      ["Pier", "Island"],
    ]);
    const out = data.routes[1]!;
    expect(out.route_id).toBe(await routeIdOf("Pier", "Island"));
    expect(out.schedules.map((s) => s.schedule_id)).toEqual([
      "weekday",
      "weekend",
    ]);
    expect(out.schedules[0]).toMatchObject({
      days: ["mon", "tue", "wed", "thu", "fri"],
      departures: ["07:30", "21:30"],
      validity: "current",
      source: "seed-weekday",
      source_url: PROV.source_url,
      checked_at: PROV.checked_at,
      license: PROV.license,
    });
    expect(out.schedules[1]!.days).toEqual(["sat", "sun"]);
  });

  it("drops expired schedules and marks future ones upcoming", async () => {
    const data = await scheduleList(
      [
        sched("old", { validFrom: "2025-01-01", validUntil: "2026-12-05" }),
        sched("now"),
        sched("later", { validFrom: "2027-01-01", validUntil: "2027-06-30" }),
      ],
      provFor("old", "now", "later"),
      "2026-12-06",
    );
    if (!data.data_available) throw new Error("unreachable");
    const s = data.routes[0]!.schedules;
    expect(s.map((x) => [x.schedule_id, x.validity])).toEqual([
      ["now", "current"],
      ["later", "upcoming"],
    ]);
  });

  it("the last valid day is still current", async () => {
    const data = await scheduleList(
      [sched("ends", { validUntil: "2026-12-06" })],
      provFor("ends"),
      "2026-12-06",
    );
    if (!data.data_available) throw new Error("unreachable");
    expect(data.routes[0]!.schedules[0]!.validity).toBe("current");
  });

  it("lists only today's and later exceptions, in date order", async () => {
    const data = await scheduleList(
      [
        sched("x", {
          exceptions: [
            { date: "2026-12-26", kind: "added", departures: ["09:00"] },
            { date: "2026-12-01", kind: "cancelled" },
            { date: "2026-12-06", kind: "cancelled", departures: ["07:30"] },
          ],
        }),
      ],
      provFor("x"),
      "2026-12-06",
    );
    if (!data.data_available) throw new Error("unreachable");
    expect(data.routes[0]!.schedules[0]!.exceptions).toEqual([
      { date: "2026-12-06", kind: "cancelled", departures: ["07:30"] },
      { date: "2026-12-26", kind: "added", departures: ["09:00"] },
    ]);
  });

  it("every schedule expired is schedule_expired with the latest end", async () => {
    const data = await scheduleList(
      [
        sched("a", { validUntil: "2026-11-30" }),
        sched("b", { validUntil: "2026-12-05" }),
      ],
      provFor("a", "b"),
      "2026-12-06",
    );
    expect(data).toEqual({
      data_available: false,
      reason: "schedule_expired",
      local_date: "2026-12-06",
      valid_until: "2026-12-05",
    });
  });

  it("no schedules at all is an available, empty list", async () => {
    const data = await scheduleList([], new Map(), "2026-12-06");
    expect(data).toEqual({
      data_available: true,
      local_date: "2026-12-06",
      routes: [],
    });
  });

  it("a schedule without provenance is never listed without it", async () => {
    const data = await scheduleList(
      [sched("with"), sched("without", { routeTo: "Elsewhere" })],
      provFor("with"),
      "2026-12-06",
    );
    if (!data.data_available) throw new Error("unreachable");
    expect(JSON.stringify(data)).not.toContain("without");
  });
});
