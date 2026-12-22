// Pure route-detail projection (08-3a): one route's schedules and the next
// seven local days of service, exceptions applied, computed for an instant in
// the destination's zone. America/Belem is UTC-3 with no DST.
import { boatRouteDataSchema } from "@guia-la/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as boats from "../src/boats";

import { routeDetail, routeIdOf } from "../src/boat-schedules";
import type { Provenance } from "../src/boat-schedules";
import type { Schedule } from "../src/boats";

const ZONE = "America/Belem";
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
  operator: "Op " + id,
  daysOfWeek: 31, // Monday to Friday
  departures: ["07:30", "21:30"],
  exceptions: [],
  validFrom: "2026-01-05",
  validUntil: "2026-12-31",
  ...over,
});
const prov = (...ids: string[]) => new Map(ids.map((id) => [id, PROV]));
// Sunday 2026-12-06 09:00 local.
const SUNDAY = new Date("2026-12-06T12:00:00Z");
afterEach(() => {
  vi.restoreAllMocks();
});

const detail = async (
  schedules: Schedule[],
  now = SUNDAY,
  provenance = prov(...schedules.map((s) => s.id)),
) => {
  const r = await routeDetail(schedules, provenance, now, ZONE);
  const wire = { ...r.data, timezone: ZONE };
  expect(boatRouteDataSchema.parse(wire)).toEqual(wire);
  return r;
};

describe("routeDetail", () => {
  it("lists seven local days from today with an honest empty Sunday", async () => {
    const { data } = await detail([sched("a")]);
    if (!data.data_available) throw new Error("unreachable");
    expect(data.route).toEqual({
      route_id: await routeIdOf("Pier", "Island"),
      route_from: "Pier",
      route_to: "Island",
    });
    expect(data.days.map((d) => [d.local_date, d.weekday, d.day])).toEqual([
      ["2026-12-06", "sun", "today"],
      ["2026-12-07", "mon", "tomorrow"],
      ["2026-12-08", "tue", "later"],
      ["2026-12-09", "wed", "later"],
      ["2026-12-10", "thu", "later"],
      ["2026-12-11", "fri", "later"],
      ["2026-12-12", "sat", "later"],
    ]);
    expect(data.days[0]!.departures).toEqual([]);
    expect(data.days[1]!.departures).toEqual([
      {
        schedule_id: "a",
        operator: "Op a",
        local_time: "07:30",
        departs_at: "2026-12-07T10:30:00.000Z",
        departed: false,
      },
      {
        schedule_id: "a",
        operator: "Op a",
        local_time: "21:30",
        departs_at: "2026-12-08T00:30:00.000Z",
        departed: false,
      },
    ]);
  });

  it("marks today's boats that have left and expires at the next one", async () => {
    // Monday 12:00 local: 07:30 has gone, 21:30 is next.
    const now = new Date("2026-12-07T15:00:00Z");
    const { data, validUntil } = await detail([sched("a")], now);
    if (!data.data_available) throw new Error("unreachable");
    expect(
      data.days[0]!.departures.map((d) => [d.local_time, d.departed]),
    ).toEqual([
      ["07:30", true],
      ["21:30", false],
    ]);
    expect(validUntil.toISOString()).toBe("2026-12-08T00:30:00.000Z");
  });

  it("after the last boat the answer lives to local midnight", async () => {
    // Monday 22:00 local (01:00Z Tuesday): the 21:30 boat has left.
    const now = new Date("2026-12-08T01:00:00Z");
    const { data, validUntil } = await detail([sched("a")], now);
    if (!data.data_available) throw new Error("unreachable");
    expect(data.local_date).toBe("2026-12-07");
    expect(data.days[0]!.departures.every((d) => d.departed)).toBe(true);
    expect(validUntil.toISOString()).toBe("2026-12-08T03:00:00.000Z");
  });

  it("21:30 local on 31 Dec is that local day, not 1 Jan", async () => {
    const now = new Date("2027-01-01T00:00:00Z"); // 31 Dec 21:00 local
    const { data } = await detail([sched("a")], now);
    if (!data.data_available) throw new Error("unreachable");
    expect(data.days[0]).toMatchObject({
      local_date: "2026-12-31",
      weekday: "thu",
      day: "today",
    });
    expect(data.days[0]!.departures.at(-1)).toMatchObject({
      local_time: "21:30",
      departs_at: "2027-01-01T00:30:00.000Z",
      departed: false,
    });
    // The window ends on 31 Dec: 1 Jan onwards has no service.
    expect(data.days.slice(1).every((d) => d.departures.length === 0)).toBe(
      true,
    );
  });

  it("applies cancelled and added dates and flags those days", async () => {
    const { data } = await detail([
      sched("a", {
        exceptions: [
          { date: "2026-12-07", kind: "cancelled" },
          { date: "2026-12-08", kind: "cancelled", departures: ["07:30"] },
          { date: "2026-12-12", kind: "added", departures: ["10:00"] },
        ],
      }),
    ]);
    if (!data.data_available) throw new Error("unreachable");
    const byDate = Object.fromEntries(data.days.map((d) => [d.local_date, d]));
    expect(byDate["2026-12-07"]).toMatchObject({
      exception: true,
      departures: [],
    });
    expect(byDate["2026-12-08"]!.exception).toBe(true);
    expect(byDate["2026-12-08"]!.departures.map((d) => d.local_time)).toEqual([
      "21:30",
    ]);
    expect(byDate["2026-12-12"]!.exception).toBe(true);
    expect(byDate["2026-12-12"]!.departures.map((d) => d.local_time)).toEqual([
      "10:00",
    ]);
    expect(byDate["2026-12-09"]!.exception).toBe(false);
  });

  it("merges schedules in departure order and keeps each operator", async () => {
    const { data } = await detail([
      sched("weekday", { departures: ["09:00"] }),
      sched("daily", { daysOfWeek: 127, departures: ["08:00", "09:00"] }),
    ]);
    if (!data.data_available) throw new Error("unreachable");
    expect(
      data.days[1]!.departures.map((d) => [d.local_time, d.schedule_id]),
    ).toEqual([
      ["08:00", "daily"],
      ["09:00", "daily"],
      ["09:00", "weekday"],
    ]);
    expect(data.days[0]!.departures.map((d) => d.schedule_id)).toEqual([
      "daily",
      "daily",
    ]);
  });

  it("an upcoming schedule starts listing on its first valid day", async () => {
    const { data } = await detail([
      sched("later", { validFrom: "2026-12-09", daysOfWeek: 127 }),
    ]);
    if (!data.data_available) throw new Error("unreachable");
    expect(data.schedules[0]!.validity).toBe("upcoming");
    expect(data.days.map((d) => d.departures.length)).toEqual([
      0, 0, 0, 2, 2, 2, 2,
    ]);
  });

  it("every schedule expired is schedule_expired with the route kept", async () => {
    const { data } = await detail([sched("a", { validUntil: "2026-12-05" })]);
    expect(data).toEqual({
      data_available: false,
      reason: "schedule_expired",
      local_date: "2026-12-06",
      valid_until: "2026-12-05",
      route: {
        route_id: await routeIdOf("Pier", "Island"),
        route_from: "Pier",
        route_to: "Island",
      },
    });
  });

  it("schedules without provenance make the route schedule_invalid", async () => {
    const { data } = await detail([sched("a")], SUNDAY, new Map());
    expect(data).toMatchObject({
      data_available: false,
      reason: "schedule_invalid",
      valid_until: null,
    });
  });

  it("converts each local date and time once, however many schedules share it", async () => {
    // Codex review on #166: 1,000 schedules with the same two times did
    // 14,000 conversions where 14 were needed.
    const spy = vi.spyOn(boats, "localInstant");
    const many = Array.from({ length: 1000 }, (_v, i) =>
      sched("s" + String(i).padStart(4, "0"), {
        daysOfWeek: 127,
        departures: ["07:30", "21:30"],
      }),
    );
    const { data } = await routeDetail(
      many,
      prov(...many.map((s) => s.id)),
      SUNDAY,
      ZONE,
    );
    if (!data.data_available) throw new Error("unreachable");
    expect(data.days[1]!.departures).toHaveLength(2000);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(14);
  });
});
