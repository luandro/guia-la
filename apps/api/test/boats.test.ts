// Pure schedule logic (07-4b). No database, no clock: every test passes the
// instant. Instants come from the America/Belem helper, never from the host
// zone, so the suite means the same thing on a UTC CI runner.
import { belemInstant } from "@guia-la/testing/belem";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  WORK_BUDGET,
  endOfLocalDay,
  localInstant,
  localParts,
  nextDepartures,
  nextLocalDateChange,
  parseSchedule,
  startOfLocalDay,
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

describe("local day bounds from the date key (DST gaps and repeats)", () => {
  const SJ = "America/St_Johns";

  it("31 Oct 2009's last instant follows the repeated hour, never before now", () => {
    // 23:15 NST on 31 Oct: the date is 31 Oct again after the repeated hour.
    const now = new Date("2009-11-01T02:45:00Z");
    expect(localParts(now, SJ).date).toBe("2009-10-31");
    expect(startOfLocalDay(now, SJ).toISOString()).toBe(
      "2009-10-31T02:30:00.000Z",
    );
    expect(endOfLocalDay(now, SJ).toISOString()).toBe(
      "2009-11-01T03:30:00.000Z",
    );
    const next = nextLocalDateChange(now, SJ);
    expect(next.getTime()).toBeGreaterThan(now.getTime());
    expect(next.toISOString()).toBe("2009-11-01T03:30:00.000Z");
  });

  it("1 Nov 2009 starts at its first instant, before the repeated 31 Oct hour", () => {
    const now = new Date("2009-11-01T05:00:00Z");
    expect(startOfLocalDay(now, SJ).toISOString()).toBe(
      "2009-11-01T02:30:00.000Z",
    );
    expect(endOfLocalDay(now, SJ).toISOString()).toBe(
      "2009-11-02T03:30:00.000Z",
    );
    expect(nextLocalDateChange(now, SJ).toISOString()).toBe(
      "2009-11-02T03:30:00.000Z",
    );
  });

  it("31 Oct 2009's next date change is still the first midnight", () => {
    const now = new Date("2009-10-31T12:00:00Z");
    expect(nextLocalDateChange(now, SJ).toISOString()).toBe(
      "2009-11-01T02:30:00.000Z",
    );
    expect(endOfLocalDay(now, SJ).toISOString()).toBe(
      "2009-11-01T03:30:00.000Z",
    );
  });

  it("Kathmandu 1 Jan 1986 starts at 00:15, not 01:00", () => {
    const now = new Date("1986-01-01T12:00:00Z"); // 17:45 local
    expect(localParts(now, "Asia/Kathmandu").date).toBe("1986-01-01");
    expect(startOfLocalDay(now, "Asia/Kathmandu").toISOString()).toBe(
      "1985-12-31T18:30:00.000Z",
    );
    expect(endOfLocalDay(now, "Asia/Kathmandu").toISOString()).toBe(
      "1986-01-01T18:15:00.000Z",
    );
    expect(nextLocalDateChange(now, "Asia/Kathmandu").toISOString()).toBe(
      "1986-01-01T18:15:00.000Z",
    );
  });

  it("Kathmandu 31 Dec 1985 ends when 1 Jan 1986 starts at 00:15", () => {
    const now = new Date("1985-12-31T12:00:00Z");
    expect(localParts(now, "Asia/Kathmandu").date).toBe("1985-12-31");
    expect(endOfLocalDay(now, "Asia/Kathmandu").toISOString()).toBe(
      "1985-12-31T18:30:00.000Z",
    );
  });

  it("Monrovia's 1972 half-minute offset change is found to the second", () => {
    // Africa/Monrovia was UTC-00:44:30 until 1972-01-07T00:44:30Z, when 6 Jan
    // 23:59:59 local became 7 Jan 00:44:30 local: the date changes that second.
    const now = new Date("1972-01-06T23:00:00Z"); // 22:15:30 local on 6 Jan
    expect(localParts(now, "Africa/Monrovia").date).toBe("1972-01-06");
    expect(nextLocalDateChange(now, "Africa/Monrovia").toISOString()).toBe(
      "1972-01-07T00:44:30.000Z",
    );
    expect(endOfLocalDay(now, "Africa/Monrovia").toISOString()).toBe(
      "1972-01-07T00:44:30.000Z",
    );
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
    // Last valid day, last boat gone, nothing later: honest expired.
    expect(r).toMatchObject({
      available: false,
      reason: "schedule_expired",
      validUntil: "2026-12-31",
    });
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
    const s = sched({
      departures: ["23:45"],
      validFrom: "2026-01-01",
      validUntil: "2026-12-06",
    });
    expect(run([s], belemInstant("2026-12-06T23:00")).available).toBe(true);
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

// The case below checks ~1,550 instants against a reference: well under 5 s
// on an idle 8-core machine, but past vitest's 5 s default under parallel
// load (T333). The budget changes timing only, never what is asserted.
describe(
  "agreement with an independent reference over many instants",
  { timeout: 30_000 },
  () => {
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
  },
);

describe("last valid day, after the last boat (expired, not an empty all-clear)", () => {
  const s = sched({
    departures: ["08:00", "17:30"],
    validFrom: "2026-01-01",
    validUntil: "2026-12-06",
  });
  it("22:00 local on the validUntil date is schedule_expired", () => {
    expect(run([s], belemInstant("2026-12-06T22:00"))).toMatchObject({
      available: false,
      reason: "schedule_expired",
      validUntil: "2026-12-06",
      localDate: "2026-12-06",
    });
  });
  it("17:30 on that date still lists the last boat", () => {
    const d = list(run([s], belemInstant("2026-12-06T17:30")));
    expect(d.map((x) => x.localTime)).toEqual(["17:30"]);
  });
  it("a later window keeps it available with a next service date", () => {
    const later = sched({
      id: "next",
      validFrom: "2027-01-10", // beyond the 14-day listing horizon
      validUntil: "2027-03-01",
    });
    expect(run([s, later], belemInstant("2026-12-06T22:00"))).toMatchObject({
      available: true,
      departures: [],
      nextServiceDate: "2027-01-10",
    });
  });
});

describe("a later window inside the 14-day listing horizon (07-4b senior review)", () => {
  // The original fixture of the "later window" case: the next window starts on
  // 2026-12-20, 14 days after the local day, which is inside the horizon. The
  // boat is listed as a later departure, not reported as a next service date.
  it("is listed with the 'later' label and gives no next service date", () => {
    const s = sched({
      departures: ["08:00", "17:30"],
      validFrom: "2026-01-01",
      validUntil: "2026-12-06",
    });
    const later = sched({
      id: "next",
      validFrom: "2026-12-20",
      validUntil: "2027-03-01",
    });
    const r = run([s, later], belemInstant("2026-12-06T22:00"));
    expect(r).toMatchObject({ available: true, nextServiceDate: null });
    expect(list(r)[0]).toMatchObject({
      scheduleId: "next",
      localDate: "2026-12-20",
      day: "later",
    });
  });
});

describe("work budget never reports a completed search it did not finish (07-4b senior)", () => {
  it("1000 schedules starting on day 120 still give the next service date", () => {
    const many = Array.from({ length: 1000 }, (_v, i) =>
      sched({
        id: "late" + String(i).padStart(4, "0"),
        validFrom: "2027-04-05", // 120 days after 2026-12-06
        validUntil: "2027-12-31",
      }),
    );
    const r = run(many, belemInstant("2026-12-06T00:00"), 1);
    expect(r).toMatchObject({
      available: true,
      departures: [],
      nextServiceDate: "2027-04-05",
    });
  });

  it("a search the budget cuts short is unavailable, not an empty all-clear", () => {
    const never = Array.from({ length: 1000 }, (_v, i) =>
      sched({
        id: "never" + String(i).padStart(4, "0"),
        daysOfWeek: 0,
        validFrom: "2026-01-01",
        validUntil: "2027-12-31",
      }),
    );
    const r = run(never, belemInstant("2026-12-06T00:00"), 1);
    expect(r).toMatchObject({ available: false, reason: "schedule_invalid" });
  });
});

describe("rejected candidates cost no extra conversions (07-4b senior)", () => {
  it("100 dense schedules inside Berlin's repeated hour stay cheap at limit 1", () => {
    const minutes = Array.from(
      { length: 1440 },
      (_v, i) =>
        String(Math.floor(i / 60)).padStart(2, "0") +
        ":" +
        String(i % 60).padStart(2, "0"),
    );
    const dense = Array.from({ length: 100 }, (_v, i) =>
      sched({
        id: "d" + String(i).padStart(3, "0"),
        departures: minutes,
        validFrom: "2026-01-01",
        validUntil: "2026-12-31",
      }),
    );
    // 01:30Z is 02:30 CET, the second pass through the repeated hour.
    const at = new Date("2026-10-25T01:30:00Z");
    const spy = vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts");
    const r = nextDepartures(dense, at, "Europe/Berlin", 1);
    const calls = spy.mock.calls.length;
    spy.mockRestore();
    expect(list(r)[0]).toMatchObject({
      scheduleId: "d000",
      localTime: "03:00",
    });
    expect(calls).toBeLessThan(2000);
  });
});

describe("DST overlap and gap (Europe/Berlin, table driven through Intl)", () => {
  const BERLIN = "Europe/Berlin";
  it.each([
    // The wall time 02:30 happens twice on 25 Oct 2026: 00:30Z (CEST) and
    // 01:30Z (CET). The earlier instant is chosen.
    ["2026-10-25", "02:30", "2026-10-25T00:30:00.000Z"],
    ["2026-10-25", "02:00", "2026-10-25T00:00:00.000Z"],
    ["2026-10-25", "01:59", "2026-10-24T23:59:00.000Z"],
    ["2026-10-25", "03:00", "2026-10-25T02:00:00.000Z"],
    ["2026-03-29", "01:59", "2026-03-29T00:59:00.000Z"],
    ["2026-03-29", "03:00", "2026-03-29T01:00:00.000Z"],
    ["2026-07-01", "12:00", "2026-07-01T10:00:00.000Z"],
  ])("%s %s is %s", (date, time, iso) => {
    expect(localInstant(date, time, BERLIN)?.toISOString()).toBe(iso);
  });
  it("a wall time inside the spring gap does not exist", () => {
    expect(localInstant("2026-03-29", "02:30", BERLIN)).toBeNull();
    expect(localInstant("2026-03-29", "02:00", BERLIN)).toBeNull();
  });
  it("every resolved instant reads back as the wanted wall time", () => {
    for (const date of ["2026-03-29", "2026-10-25", "2026-12-31"]) {
      for (let m = 0; m < 24 * 60; m += 15) {
        const time =
          String(Math.floor(m / 60)).padStart(2, "0") +
          ":" +
          String(m % 60).padStart(2, "0");
        const at = localInstant(date, time, BERLIN);
        if (at !== null) {
          expect(localParts(at, BERLIN), date + " " + time).toEqual({
            date,
            time,
          });
        }
      }
    }
  });
  it("a departure in the overlap is listed once, at the earlier instant", () => {
    const s = sched({
      departures: ["02:30"],
      validFrom: "2026-10-25",
      validUntil: "2026-10-25",
    });
    const r = nextDepartures([s], new Date("2026-10-24T22:00:00Z"), BERLIN, 5);
    const d = r.available ? r.departures : [];
    expect(d.map((x) => x.departsAt.toISOString())).toEqual([
      "2026-10-25T00:30:00.000Z",
    ]);
  });
  describe("a departure in the gap is skipped and logged with a fixed category", () => {
    afterEach(() => vi.restoreAllMocks());
    it("skips the departure and logs no values", () => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      const s = sched({
        departures: ["02:30", "09:00"],
        validFrom: "2026-03-29",
        validUntil: "2026-03-29",
      });
      const r = nextDepartures(
        [s],
        new Date("2026-03-28T22:00:00Z"),
        BERLIN,
        5,
      );
      const d = r.available ? r.departures : [];
      expect(d.map((x) => x.localTime)).toEqual(["09:00"]);
      expect(spy).toHaveBeenCalledWith("departure skipped", {
        category: "nonexistent_local_time",
      });
    });
  });
});

describe("bounded work per request", () => {
  const counted = <T extends object>(target: T, key: string | null) => {
    const reads = { n: 0 };
    const proxy = new Proxy(target, {
      get(obj, prop, receiver) {
        if (key === null || prop === key) reads.n++;
        return Reflect.get(obj, prop, receiver);
      },
    });
    return { proxy, reads };
  };

  it("rejects a row with more than 400 exceptions at decode", () => {
    const exceptions = Array.from({ length: 401 }, (_v, i) => ({
      date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
      kind: "cancelled" as const,
    }));
    const row = { ...sched(), exceptions };
    expect(parseSchedule(row)).toBeNull();
    expect(
      parseSchedule({ ...row, exceptions: exceptions.slice(0, 400) }),
    ).not.toBeNull();
  });

  it("indexes exceptions once, not once per scanned day", () => {
    const exceptions = Array.from({ length: 366 }, (_v, i) => ({
      date: new Date(Date.UTC(2026, 11, 6 + i)).toISOString().slice(0, 10),
      kind: "cancelled" as const,
    }));
    const { proxy, reads } = counted(exceptions, null);
    const s = sched({
      validFrom: "2026-01-01",
      validUntil: "2027-12-31",
      exceptions: proxy,
    });
    const r = run([s], belemInstant("2026-12-06T00:00"));
    // Every day of the lookahead is cancelled: nothing listed, and the scan
    // finishes (the first uncancelled day is 366 days out).
    expect(r).toMatchObject({ available: true, departures: [] });
    expect(reads.n).toBeLessThanOrEqual(5 * exceptions.length);
  });

  it("stops the date scan at the work budget", () => {
    const schedules = Array.from({ length: 1000 }, (_v, i) => {
      const { proxy, reads } = counted(
        sched({
          id: "far-" + i,
          validFrom: "2099-01-01",
          validUntil: "2099-12-31",
        }),
        "validFrom",
      );
      return { s: proxy, reads };
    });
    const r = run(
      schedules.map((x) => x.s),
      belemInstant("2026-12-06T08:00"),
    );
    expect(r).toMatchObject({ available: true, departures: [] });
    const total = schedules.reduce((sum, x) => sum + x.reads.n, 0);
    expect(WORK_BUDGET).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(WORK_BUDGET);
  });

  it("converts only the departures it can list, not a whole dense timetable", () => {
    const minutes = Array.from(
      { length: 1440 },
      (_v, i) =>
        String(Math.floor(i / 60)).padStart(2, "0") +
        ":" +
        String(i % 60).padStart(2, "0"),
    );
    const dense = Array.from({ length: 100 }, (_v, i) =>
      sched({ id: "d" + String(i).padStart(3, "0"), departures: minutes }),
    );
    const spy = vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts");
    const d = list(run(dense, belemInstant("2026-12-06T00:00"), 1));
    const calls = spy.mock.calls.length;
    spy.mockRestore();
    expect(d).toHaveLength(1);
    expect(d[0]?.scheduleId).toBe("d000");
    expect(d[0]?.localTime).toBe("00:00");
    expect(calls).toBeLessThan(2000);
  });

  it("the budget never hides a departure inside the listing horizon", () => {
    const many = Array.from({ length: 1000 }, (_v, i) =>
      sched({ id: "m" + String(i).padStart(4, "0"), departures: ["08:00"] }),
    );
    const d = list(run(many, belemInstant("2026-12-06T00:00"), 20));
    expect(d).toHaveLength(20);
    expect(d[0]?.localDate).toBe("2026-12-06");
  });
});
