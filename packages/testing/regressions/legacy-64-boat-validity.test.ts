import { readFileSync } from "node:fs";

import { boatScheduleFileSchema } from "@guia-la/core";
import type { BoatSchedule } from "@guia-la/core";
import { belemInstant } from "@guia-la/testing/belem";
import { describe, expect, it } from "vitest";

import { nextDepartures } from "../../../apps/api/src/boats";
import type { Schedule } from "../../../apps/api/src/boats";

/**
 * Trap `legacy-64-boat-validity` (legacy issue #64) — ACTIVE.
 *
 * Failure class: next-boat logic reads the device clock, ignores the weekday
 * mask and the validity window, and labels a wrong departure "tomorrow".
 *
 * The behaviour lives server-side in `apps/api/src/boats.ts`
 * (`nextDepartures`); the widget only renders the API response. The synthetic
 * fixture has Mon-Fri and Sat-Sun windows ending 2026-12-20 and one daily
 * window that ended 2025-12-31. Every case passes an explicit instant and the
 * America/Belem zone, never the host clock.
 */

const ZONE = "America/Belem";
const BIT = { mon: 1, tue: 2, wed: 4, thu: 8, fri: 16, sat: 32, sun: 64 };

function fixtureSchedules(): Schedule[] {
  const file = new URL("../../fixtures/cotijuba/boats.json", import.meta.url);
  const parsed = boatScheduleFileSchema.parse(
    JSON.parse(readFileSync(file, "utf8")),
  );
  return parsed.map((s: BoatSchedule) => ({
    id: s.id,
    routeFrom: s.route.from,
    routeTo: s.route.to,
    operator: s.operator,
    daysOfWeek: s.days.reduce((mask, d) => mask | BIT[d], 0),
    departures: s.departures,
    exceptions: [],
    validFrom: s.validFrom,
    validUntil: s.validUntil,
  }));
}

const at = (local: string, limit = 5) =>
  nextDepartures(fixtureSchedules(), belemInstant(local), ZONE, limit);
const departures = (r: ReturnType<typeof at>) =>
  r.available ? r.departures : [];

describe("legacy-64-boat-validity (#64: next boat ignores weekday and validity window)", () => {
  it("an expired window is never offered as live", () => {
    // Sunday 6 Dec 2026: fx-boat-003 (daily) ended 2025-12-31.
    const d = departures(at("2026-12-06T07:00", 20));
    expect(d.length).toBeGreaterThan(0);
    expect(d.some((x) => x.scheduleId === "fx-boat-003")).toBe(false);
    expect(d.every((x) => x.localDate <= "2026-12-20")).toBe(true);
  });

  it("the weekday mask is read in the local day, not the UTC day", () => {
    // 02:30Z on Monday is Sunday 23:30 in Belem: the Mon-Fri boat is
    // tomorrow, and nothing runs on the rest of Sunday.
    const r = nextDepartures(
      fixtureSchedules(),
      new Date("2026-12-07T02:30:00Z"),
      ZONE,
      1,
    );
    const first = departures(r)[0];
    expect(first).toMatchObject({
      scheduleId: "fx-boat-001",
      localDate: "2026-12-07",
      localTime: "07:30",
      day: "tomorrow",
    });
  });

  it("a weekend boat is not offered on a weekday and is labelled correctly", () => {
    // Friday 4 Dec after the last weekday boat: Saturday is "tomorrow",
    // Sunday is "later", never the other way round.
    const d = departures(at("2026-12-04T18:00", 3));
    expect(d.map((x) => [x.scheduleId, x.localDate, x.day])).toEqual([
      ["fx-boat-002", "2026-12-05", "tomorrow"],
      ["fx-boat-002", "2026-12-05", "tomorrow"],
      ["fx-boat-002", "2026-12-06", "later"],
    ]);
  });

  it("the last valid day after the last boat is honestly expired", () => {
    const r = at("2026-12-20T15:00");
    expect(r).toMatchObject({
      available: false,
      reason: "schedule_expired",
      validUntil: "2026-12-20",
    });
  });

  it("the day an old window ended lists nothing from it as tomorrow", () => {
    // 22:00 on 2025-12-31: the daily boat is done; the next window starts on
    // 2026-01-05, so that is the first boat, labelled "later", not "tomorrow".
    const d = departures(at("2025-12-31T22:00", 1));
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({
      scheduleId: "fx-boat-001",
      localDate: "2026-01-05",
      day: "later",
    });
  });

  it("21:30 local on 31 Dec is that local day when UTC is already 1 Jan", () => {
    const s: Schedule = {
      id: "ny",
      routeFrom: "A",
      routeTo: "B",
      operator: "Op",
      daysOfWeek: 127,
      departures: ["21:30"],
      exceptions: [],
      validFrom: "2026-12-31",
      validUntil: "2026-12-31",
    };
    const r = nextDepartures([s], new Date("2027-01-01T00:00:00Z"), ZONE, 1);
    expect(departures(r)[0]).toMatchObject({
      localDate: "2026-12-31",
      localTime: "21:30",
      day: "today",
    });
  });
});
