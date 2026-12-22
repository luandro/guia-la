// Boat schedule list and route detail payloads (08-3a schema preparation).
// Shapes and bounds only: no operation is registered here.
import { describe, expect, it } from "vitest";

import {
  boatRouteDataSchema,
  boatRouteParamsSchema,
  boatScheduleListDataSchema,
  routeIdSchema,
} from "./boat-schedules";

const provenance = {
  source: "Synthetic River Line timetable",
  source_url: "https://example.org/timetable",
  checked_at: "2026-11-01T00:00:00.000Z",
  license: "CC-BY-4.0",
};
const schedule = {
  schedule_id: "fx-boat-001",
  operator: "Synthetic River Line",
  days: ["mon", "tue", "wed", "thu", "fri"],
  departures: ["07:30", "12:30"],
  valid_from: "2026-01-05",
  valid_until: "2026-12-31",
  validity: "current",
  exceptions: [
    { date: "2026-12-25", kind: "cancelled" },
    { date: "2026-12-26", kind: "added", departures: ["09:00"] },
  ],
  ...provenance,
};
const route = {
  route_id: "r-0123456789abcdef",
  route_from: "Synthetic Pier A",
  route_to: "Synthetic Pier B",
};
const list = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-06",
  routes: [{ ...route, schedules: [schedule] }],
};
const day = (local_date: string, weekday: string, departures: object[]) => ({
  local_date,
  weekday,
  day: "later",
  exception: false,
  departures,
});
const detail = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-06",
  route,
  schedules: [schedule],
  days: [
    { ...day("2026-12-06", "sun", []), day: "today" },
    {
      ...day("2026-12-07", "mon", [
        {
          schedule_id: "fx-boat-001",
          operator: "Synthetic River Line",
          local_time: "07:30",
          departs_at: "2026-12-07T10:30:00.000Z",
          departed: false,
        },
      ]),
      day: "tomorrow",
    },
  ],
};

describe("route ids", () => {
  it.each(["r-0123456789abcdef", "r-ffffffffffffffff"])("accepts %s", (id) => {
    expect(routeIdSchema.safeParse(id).success).toBe(true);
  });
  it.each([
    "r-0123456789ABCDEF",
    "r-0123",
    "0123456789abcdef",
    "r-0123456789abcdef0",
    "../r-0123456789abcdef",
    "",
  ])("rejects %s", (id) => {
    expect(routeIdSchema.safeParse(id).success).toBe(false);
  });
  it("route params need a destination slug and a route id", () => {
    expect(
      boatRouteParamsSchema.safeParse({
        slug: "cotijuba",
        routeId: "r-0123456789abcdef",
      }).success,
    ).toBe(true);
    expect(
      boatRouteParamsSchema.safeParse({ slug: "cotijuba", routeId: "x" })
        .success,
    ).toBe(false);
  });
});

describe("schedule list payload", () => {
  it("accepts a list with provenance on every schedule", () => {
    expect(boatScheduleListDataSchema.parse(list)).toEqual(list);
  });

  it("accepts an empty destination as available with no routes", () => {
    expect(
      boatScheduleListDataSchema.safeParse({ ...list, routes: [] }).success,
    ).toBe(true);
  });

  it.each(["source", "source_url", "checked_at", "license"])(
    "rejects a schedule without %s",
    (key) => {
      const partial = { ...schedule } as Record<string, unknown>;
      delete partial[key];
      const body = { ...list, routes: [{ ...route, schedules: [partial] }] };
      expect(boatScheduleListDataSchema.safeParse(body).success).toBe(false);
    },
  );

  it.each([
    ["an unknown weekday", { days: ["mon", "funday"] }],
    ["no weekday", { days: [] }],
    ["a repeated weekday", { days: ["mon", "mon"] }],
    ["a bad wall time", { departures: ["7:30"] }],
    ["no departures", { departures: [] }],
    ["an expired validity", { validity: "expired" }],
    ["a bad date", { valid_until: "2026-02-30" }],
    [
      "an added date without times",
      { exceptions: [{ date: "2026-12-26", kind: "added" }] },
    ],
    ["an extra key", { note: "x" }],
  ])("rejects %s", (_name, over) => {
    const body = {
      ...list,
      routes: [{ ...route, schedules: [{ ...schedule, ...over }] }],
    };
    expect(boatScheduleListDataSchema.safeParse(body).success).toBe(false);
  });

  it("an unavailable list carries no routes, only why", () => {
    const unavailable = {
      data_available: false,
      reason: "schedule_expired",
      timezone: "America/Belem",
      local_date: "2027-03-01",
      valid_until: "2026-12-31",
    };
    expect(boatScheduleListDataSchema.safeParse(unavailable).success).toBe(
      true,
    );
    expect(
      boatScheduleListDataSchema.safeParse({ ...unavailable, routes: [] })
        .success,
    ).toBe(false);
  });
});

describe("route detail payload", () => {
  it("accepts a route with schedules and server-computed days", () => {
    expect(boatRouteDataSchema.parse(detail)).toEqual(detail);
  });

  it("a day with no service is an empty list, not a missing day", () => {
    const parsed = boatRouteDataSchema.parse(detail);
    if (!parsed.data_available) throw new Error("unreachable");
    expect(parsed.days[0]?.departures).toEqual([]);
  });

  it("caps the days at one week", () => {
    const days = Array.from({ length: 8 }, (_v, i) =>
      day(`2026-12-${String(6 + i).padStart(2, "0")}`, "mon", []),
    );
    expect(boatRouteDataSchema.safeParse({ ...detail, days }).success).toBe(
      false,
    );
  });

  it.each([
    ["a bad weekday", { weekday: "monday" }],
    ["a bad day", { day: "yesterday" }],
    ["a missing exception flag", { exception: undefined }],
  ])("rejects a day with %s", (_name, over) => {
    const days = [{ ...detail.days[0], ...over }];
    expect(boatRouteDataSchema.safeParse({ ...detail, days }).success).toBe(
      false,
    );
  });

  it("an unavailable route carries no days and no schedules", () => {
    const unavailable = {
      data_available: false,
      reason: "schedule_expired",
      timezone: "America/Belem",
      local_date: "2027-03-01",
      route,
      valid_until: "2026-12-31",
    };
    expect(boatRouteDataSchema.safeParse(unavailable).success).toBe(true);
    expect(
      boatRouteDataSchema.safeParse({
        ...unavailable,
        reason: "schedule_invalid",
        valid_until: null,
        route: null,
      }).success,
    ).toBe(true);
    expect(
      boatRouteDataSchema.safeParse({ ...unavailable, days: [] }).success,
    ).toBe(false);
  });
});
