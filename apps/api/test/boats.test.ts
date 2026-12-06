// Pure schedule logic (07-4b). No database, no clock: every test passes the
// instant. Instants come from the America/Belem helper, never from the host
// zone, so the suite means the same thing on a UTC CI runner.
import { belemInstant } from "@guia-la/testing/belem";
import { describe, expect, it } from "vitest";

import {
  endOfLocalDay,
  localInstant,
  localParts,
  nextDepartures,
  parseSchedule,
} from "../src/boats";
import type { Schedule } from "../src/boats";

const ZONE = "America/Belem";
const DAILY = 127;
const MON = 1;
const SAT_SUN = 32 + 64;

function sched(over: Partial<Schedule> = {}): Schedule {
  return {
    id: "s1",
    routeFrom: "Pier A",
    routeTo: "Pier B",
    operator: "Op",
    daysOfWeek: DAILY,
    departures: ["08:00"],
    exceptions: [],
    validFrom: "2026-01-01",
    validUntil: "2026-12-31",
    ...over,
  };
}
const run = (s: Schedule[], at: Date, limit = 5) =>
  nextDepartures(s, at, ZONE, limit);
const list = (r: ReturnType<typeof run>) => {
  if (!r.available) throw new Error("expected available");
  return r.departures;
};

describe("local conversion", () => {
  it.each([
    ["2027-01-01T00:30:00Z", "2026-12-31", "21:30"],
    ["2026-12-07T02:30:00Z", "2026-12-06", "23:30"],
    ["2026-12-07T02:59:59Z", "2026-12-06", "23:59"],
    ["2026-12-07T03:00:00Z", "2026-12-07", "00:00"],
    ["2026-12-31T23:59:00Z", "2026-12-31", "20:59"],
    ["2027-01-01T00:00:00Z", "2026-12-31", "21:00"],
  ])("%s is local %s %s", (iso, date, time) => {
    expect(localParts(new Date(iso), ZONE)).toEqual({ date, time });
  });

  it("round-trips a local wall time to its UTC instant", () => {
    expect(localInstant("2026-12-31", "21:30", ZONE)?.toISOString()).toBe(
      "2027-01-01T00:30:00.000Z",
    );
    expect(localInstant("2026-12-06", "00:00", ZONE)?.toISOString()).toBe(
      "2026-12-06T03:00:00.000Z",
    );
  });

  it("the end of the local day is the next local midnight", () => {
    expect(
      endOfLocalDay(new Date("2026-12-07T02:30:00Z"), ZONE).toISOString(),
    ).toBe("2026-12-07T03:00:00.000Z");
  });
});

describe("local day, not UTC day", () => {
  it("21:30 local on 31 Dec belongs to 31 Dec when UTC is already 1 Jan", () => {
    // Window ends on 31 Dec: a UTC date key (1 Jan) would see no live schedule.
    const s = sched({
      departures: ["21:30"],
      validFrom: "2026-12-31",
      validUntil: "2026-12-31",
    });
    for (const at of [
      belemInstant("2026-12-31T21:00"), // 00:00Z on 1 Jan
      belemInstant("2026-12-31T21:29"),
      belemInstant("2026-12-31T21:30"), // departs this minute: still listed
    ]) {
      const d = list(run([s], at));
      expect(d).toHaveLength(1);
      expect(d[0]).toMatchObject({
        localDate: "2026-12-31",
        localTime: "21:30",
        day: "today",
      });
      expect(d[0]?.departsAt.toISOString()).toBe("2027-01-01T00:30:00.000Z");
    }
  });

  it("a departure that has left is gone; the window has ended", () => {
    const s = sched({
      departures: ["21:30"],
      validFrom: "2026-12-31",
      validUntil: "2026-12-31",
    });
    const r = run([s], belemInstant("2026-12-31T21:31"));
    expect(list(r)).toEqual([]);
  });

  it("23:59 to 00:00 rolls to the next local day", () => {
    const s = sched({ departures: ["00:15"] });
    const before = list(run([s], belemInstant("2026-12-30T23:59")));
    expect(before[0]).toMatchObject({
      localDate: "2026-12-31",
      localTime: "00:15",
      day: "tomorrow",
    });
    const after = list(run([s], belemInstant("2026-12-31T00:00")));
    expect(after[0]).toMatchObject({ localDate: "2026-12-31", day: "today" });
  });

  it("at 02:30Z the local day is the previous one (Sunday 23:30, not Monday)", () => {
    const at = new Date("2026-12-07T02:30:00Z"); // Monday in UTC
    const weekend = sched({
      daysOfWeek: SAT_SUN,
      departures: ["23:45"],
      validFrom: "2026-12-06",
      validUntil: "2026-12-06",
    });
    const d = list(run([weekend], at));
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ localDate: "2026-12-06", day: "today" });

    // A Monday-only boat is tomorrow, not today.
    const monday = sched({ daysOfWeek: MON, departures: ["08:00"] });
    const m = list(run([monday], at));
    expect(m[0]).toMatchObject({ localDate: "2026-12-07", day: "tomorrow" });
    expect(m[0]?.departsAt.toISOString()).toBe("2026-12-07T11:00:00.000Z");
  });
});

describe("validity window and weekday mask", () => {
  it("both edges are inclusive local dates", () => {
    const s = sched({ validFrom: "2026-12-10", validUntil: "2026-12-12" });
    const d = list(run([s], belemInstant("2026-12-09T00:00"), 10));
    expect(d.map((x) => x.localDate)).toEqual([
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
    ]);
  });

  it("the last valid day's late departure is kept, the day after is not", () => {
    const s = sched({
      departures: ["23:50"],
      validFrom: "2026-12-10",
      validUntil: "2026-12-12",
    });
    const d = list(run([s], belemInstant("2026-12-12T23:00"), 10));
    expect(d.map((x) => x.localDate)).toEqual(["2026-12-12"]);
  });

  it("the mask is read per local day: bit 0 is Monday, bit 6 Sunday", () => {
    const base = belemInstant("2026-12-06T00:00"); // Sunday
    const names = [
      "2026-12-07", // Mon
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-06", // Sun
    ];
    names.forEach((date, bit) => {
      const d = list(run([sched({ daysOfWeek: 1 << bit })], base, 1));
      expect(d[0]?.localDate, "bit " + bit).toBe(date);
    });
  });

  it("an expired window is never returned (legacy #64)", () => {
    const live = sched({ id: "live", departures: ["10:00"] });
    const expired = sched({
      id: "old",
      departures: ["09:00"],
      validFrom: "2025-01-01",
      validUntil: "2025-12-31",
    });
    const d = list(run([expired, live], belemInstant("2026-12-06T08:00"), 10));
    expect(d.every((x) => x.scheduleId === "live")).toBe(true);
    expect(d[0]?.localTime).toBe("10:00");
  });

  it("every schedule expired: honest unavailable with the latest end date", () => {
    const r = run(
      [
        sched({ validFrom: "2025-01-01", validUntil: "2025-06-30" }),
        sched({ id: "s2", validFrom: "2025-07-01", validUntil: "2025-12-31" }),
      ],
      belemInstant("2026-12-06T08:00"),
    );
    expect(r).toMatchObject({
      available: false,
      reason: "schedule_expired",
      validUntil: "2025-12-31",
      localDate: "2026-12-06",
    });
  });

  it("the last valid day is not expired; the day after is", () => {
    const s = sched({ validFrom: "2026-01-01", validUntil: "2026-12-06" });
    expect(run([s], belemInstant("2026-12-06T23:59")).available).toBe(true);
    expect(run([s], belemInstant("2026-12-07T00:00")).available).toBe(false);
    // 02:30Z on 7 Dec is still 6 Dec locally: not expired.
    expect(run([s], new Date("2026-12-07T02:30:00Z")).available).toBe(true);
  });

  it("not yet started: empty list, available, next service date", () => {
    const s = sched({ validFrom: "2027-02-01", validUntil: "2027-12-31" });
    const r = run([s], belemInstant("2026-12-06T08:00"));
    expect(r).toMatchObject({
      available: true,
      departures: [],
      nextServiceDate: "2027-02-01",
    });
  });

  it("no schedules at all: empty and available, not an error", () => {
    expect(run([], belemInstant("2026-12-06T08:00"))).toMatchObject({
      available: true,
      departures: [],
      nextServiceDate: null,
    });
  });

  it("no service today but service within two weeks lists it", () => {
    const s = sched({ daysOfWeek: MON });
    const r = run([s], belemInstant("2026-12-06T08:00"));
    expect(list(r)[0]?.localDate).toBe("2026-12-07");
  });
});

describe("exceptions", () => {
  const at = belemInstant("2026-12-06T00:00");
  it("a cancelled date removes the whole day", () => {
    const s = sched({
      exceptions: [{ date: "2026-12-06", kind: "cancelled" }],
    });
    expect(list(run([s], at, 2)).map((x) => x.localDate)).toEqual([
      "2026-12-07",
      "2026-12-08",
    ]);
  });
  it("a cancelled time removes only that departure", () => {
    const s = sched({
      departures: ["08:00", "17:00"],
      exceptions: [
        { date: "2026-12-06", kind: "cancelled", departures: ["08:00"] },
      ],
    });
    const d = list(run([s], at, 2));
    expect(d.map((x) => x.localDate + " " + x.localTime)).toEqual([
      "2026-12-06 17:00",
      "2026-12-07 08:00",
    ]);
  });
  it("an added date runs outside the weekday mask", () => {
    const s = sched({
      daysOfWeek: MON,
      exceptions: [
        { date: "2026-12-09", kind: "added", departures: ["12:00"] },
      ],
    });
    const d = list(run([s], at, 3));
    expect(d.map((x) => x.localDate + " " + x.localTime)).toEqual([
      "2026-12-07 08:00",
      "2026-12-09 12:00",
      "2026-12-14 08:00",
    ]);
  });
  it("an added date outside the validity window is ignored", () => {
    const s = sched({
      validUntil: "2026-12-10",
      exceptions: [
        { date: "2026-12-20", kind: "added", departures: ["12:00"] },
      ],
    });
    const d = list(run([s], at, 30));
    expect(d.some((x) => x.localDate === "2026-12-20")).toBe(false);
  });
  it("cancelled then added on the same date runs the added times", () => {
    const s = sched({
      exceptions: [
        { date: "2026-12-06", kind: "cancelled" },
        { date: "2026-12-06", kind: "added", departures: ["09:30"] },
      ],
    });
    expect(list(run([s], at, 1))[0]).toMatchObject({
      localDate: "2026-12-06",
      localTime: "09:30",
    });
  });
});

describe("ordering and limit", () => {
  it("merges schedules by instant, ties by id, and honors the limit", () => {
    const a = sched({ id: "b-late", departures: ["08:00", "20:00"] });
    const b = sched({ id: "a-early", departures: ["08:00", "12:00"] });
    const d = list(run([a, b], belemInstant("2026-12-06T00:00"), 4));
    expect(d.map((x) => x.localTime + " " + x.scheduleId)).toEqual([
      "08:00 a-early",
      "08:00 b-late",
      "12:00 a-early",
      "20:00 b-late",
    ]);
  });
});

describe("parseSchedule", () => {
  const row = {
    id: "r1",
    routeFrom: "A",
    routeTo: "B",
    operator: "O",
    daysOfWeek: 31,
    departures: ["07:30", "07:30", "06:00"],
    exceptions: [],
    validFrom: "2026-01-01",
    validUntil: "2026-12-31",
  };
  it("sorts and de-duplicates departures", () => {
    expect(parseSchedule(row)?.departures).toEqual(["06:00", "07:30"]);
  });
  it.each([
    ["mask 0", { daysOfWeek: 0 }],
    ["mask 128", { daysOfWeek: 128 }],
    ["time 24:00", { departures: ["24:00"] }],
    ["no departures", { departures: [] }],
    ["impossible date", { validFrom: "2026-02-30" }],
    ["window reversed", { validFrom: "2026-12-31", validUntil: "2026-01-01" }],
    ["exception not an object", { exceptions: ["2026-12-06"] }],
    [
      "exception unknown kind",
      { exceptions: [{ date: "2026-12-06", kind: "x" }] },
    ],
    [
      "added without times",
      { exceptions: [{ date: "2026-12-06", kind: "added" }] },
    ],
    [
      "exception bad date",
      { exceptions: [{ date: "2026-13-06", kind: "cancelled" }] },
    ],
  ])("rejects %s", (_n, over) => {
    expect(parseSchedule({ ...row, ...over })).toBeNull();
  });
});

describe("agreement with an independent reference over many instants", () => {
  // The reference builds each candidate instant with the Belem test helper and
  // reads the weekday from the calendar date, never from the instant.
  const s = sched({
    daysOfWeek: 1 | 4 | 32, // Mon, Wed, Sat
    departures: ["00:10", "07:30", "21:00", "21:30", "23:59"],
    validFrom: "2026-12-29",
    validUntil: "2027-01-02",
  });
  function reference(at: Date, n: number) {
    const out: Date[] = [];
    for (let day = 0; day < 40 && out.length < n; day++) {
      const d = new Date(Date.UTC(2026, 11, 20 + day))
        .toISOString()
        .slice(0, 10);
      if (d < s.validFrom || d > s.validUntil) continue;
      const weekday = (new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7;
      if (!((s.daysOfWeek >> weekday) & 1)) continue;
      for (const t of s.departures) {
        const instant = belemInstant(d + "T" + t);
        if (instant >= at) out.push(instant);
      }
    }
    return out.slice(0, n).map((x) => x.toISOString());
  }
  it("matches every 7 minutes from 27 Dec to 3 Jan", () => {
    let checked = 0;
    for (
      let t = Date.parse("2026-12-27T00:00:00Z");
      t < Date.parse("2027-01-03T12:00:00Z");
      t += 7 * 60_000
    ) {
      const at = new Date(t);
      const r = run([s], at, 3);
      const got = (r.available ? r.departures : []).map((x) =>
        x.departsAt.toISOString(),
      );
      expect(got, at.toISOString()).toEqual(reference(at, 3));
      checked++;
    }
    expect(checked).toBeGreaterThan(1400);
  });
});
