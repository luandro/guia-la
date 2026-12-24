// Pure projections for the boat schedule list and route detail (08-3a). No
// database and no clock: the caller passes parsed schedules, their record
// provenance and the destination's local date. Every day-level decision
// (expired, current, upcoming, which exceptions still matter) is made here on
// the local calendar date, never on the client.
import type {
  BoatSchedulePayload,
  WeekdayCode,
  routeDaySchema,
} from "@guia-la/contracts";
import { ROUTE_DAYS, WEEKDAY_CODES } from "@guia-la/contracts";
import type { z } from "zod";

import {
  addDays,
  localInstant,
  localParts,
  nextLocalDateChange,
  timesOnDate,
} from "./boats";
import type { Schedule } from "./boats";

/** The record provenance of one published schedule, as the wire spells it. */
export interface Provenance {
  source: string;
  source_url: string;
  checked_at: string;
  license: string;
}

export interface ListedRoute {
  route_id: string;
  route_from: string;
  route_to: string;
  schedules: BoatSchedulePayload[];
}

export type ScheduleListResult =
  | { data_available: true; local_date: string; routes: ListedRoute[] }
  | {
      data_available: false;
      reason: "schedule_expired";
      local_date: string;
      valid_until: string;
    };

const encoder = new TextEncoder();

/**
 * A route's opaque id: "r-" and the first 16 hex digits of SHA-256 over the
 * endpoint names joined by NUL (a byte no name holds), so ("ab","c") and
 * ("a","bc") differ and direction matters.
 */
export async function routeIdOf(from: string, to: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(from + "\u0000" + to),
  );
  const hex = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return "r-" + hex.slice(0, 16);
}

/** The weekday codes of a days mask (bit 0 = Monday ... bit 6 = Sunday). */
export function weekdaysOf(mask: number): WeekdayCode[] {
  return WEEKDAY_CODES.filter((_code, bit) => ((mask >> bit) & 1) === 1);
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** One schedule on the wire, or null when its provenance is missing. */
export function schedulePayload(
  s: Schedule,
  provenance: Provenance | undefined,
  today: string,
): BoatSchedulePayload | null {
  if (provenance === undefined) return null;
  const exceptions = s.exceptions
    .filter((e) => e.date >= today)
    .sort((a, b) => byText(a.date, b.date) || byText(a.kind, b.kind))
    .map((e) =>
      e.kind === "added"
        ? {
            date: e.date,
            kind: "added" as const,
            departures: e.departures ?? [],
          }
        : e.departures === undefined
          ? { date: e.date, kind: "cancelled" as const }
          : {
              date: e.date,
              kind: "cancelled" as const,
              departures: e.departures,
            },
    );
  return {
    schedule_id: s.id,
    operator: s.operator,
    days: weekdaysOf(s.daysOfWeek),
    departures: [...s.departures],
    valid_from: s.validFrom,
    valid_until: s.validUntil,
    validity: s.validFrom <= today ? "current" : "upcoming",
    exceptions,
    ...provenance,
  };
}

const scheduleOrder = (a: Schedule, b: Schedule) =>
  byText(a.validFrom, b.validFrom) ||
  byText(a.operator, b.operator) ||
  byText(a.id, b.id);

/**
 * Every route with its current and upcoming schedules, routes ordered by
 * their endpoints. Expired schedules are left out; when every schedule has
 * expired the answer is schedule_expired, never an empty "all clear".
 */
export async function scheduleList(
  schedules: Schedule[],
  provenance: Map<string, Provenance>,
  today: string,
): Promise<ScheduleListResult> {
  if (schedules.length > 0 && schedules.every((s) => s.validUntil < today)) {
    return {
      data_available: false,
      reason: "schedule_expired",
      local_date: today,
      valid_until: schedules
        .map((s) => s.validUntil)
        .sort()
        .at(-1) as string,
    };
  }
  const groups = new Map<string, Schedule[]>();
  for (const s of [...schedules].sort(scheduleOrder)) {
    if (s.validUntil < today) continue;
    const key = s.routeFrom + "\u0000" + s.routeTo;
    const list = groups.get(key);
    if (list === undefined) groups.set(key, [s]);
    else list.push(s);
  }
  const routes: ListedRoute[] = [];
  for (const group of groups.values()) {
    const first = group[0] as Schedule;
    const payloads: BoatSchedulePayload[] = [];
    for (const s of group) {
      const p = schedulePayload(s, provenance.get(s.id), today);
      if (p === null) {
        console.error("response row dropped", {
          category: "contract_violation",
          kind: "boat_schedule_provenance",
        });
      } else payloads.push(p);
    }
    if (payloads.length === 0) continue;
    routes.push({
      route_id: await routeIdOf(first.routeFrom, first.routeTo),
      route_from: first.routeFrom,
      route_to: first.routeTo,
      schedules: payloads,
    });
  }
  routes.sort(
    (a, b) =>
      byText(a.route_from, b.route_from) || byText(a.route_to, b.route_to),
  );
  return { data_available: true, local_date: today, routes };
}

type RouteDay = z.infer<typeof routeDaySchema>;
interface RouteRef {
  route_id: string;
  route_from: string;
  route_to: string;
}

export interface RouteDetailResult {
  data:
    | {
        data_available: true;
        local_date: string;
        route: RouteRef;
        schedules: BoatSchedulePayload[];
        days: RouteDay[];
      }
    | {
        data_available: false;
        reason: "schedule_expired" | "schedule_invalid";
        local_date: string;
        valid_until: string | null;
        route: RouteRef;
      };
  /** When the answer may first change: the next departure or date change. */
  validUntil: Date;
}

/** The weekday code of a calendar date, from the date alone. */
function weekdayOfDate(date: string): WeekdayCode {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const bit = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return WEEKDAY_CODES[bit] as WeekdayCode;
}

/**
 * One route's schedules (all sharing route_from and route_to, at least one)
 * and the next ROUTE_DAYS local days of service from the instant. Departures
 * already gone today stay listed as departed; the answer expires at the next
 * departure still to come today, or at the next local date change.
 */
export async function routeDetail(
  group: Schedule[],
  provenance: Map<string, Provenance>,
  now: Date,
  zone: string,
): Promise<RouteDetailResult> {
  const first = group[0] as Schedule;
  const route: RouteRef = {
    route_id: await routeIdOf(first.routeFrom, first.routeTo),
    route_from: first.routeFrom,
    route_to: first.routeTo,
  };
  const today = localParts(now, zone).date;
  let validUntil = nextLocalDateChange(now, zone);
  if (group.every((s) => s.validUntil < today)) {
    return {
      data: {
        data_available: false,
        reason: "schedule_expired",
        local_date: today,
        valid_until: group
          .map((s) => s.validUntil)
          .sort()
          .at(-1) as string,
        route,
      },
      validUntil,
    };
  }
  const live = [...group].sort(scheduleOrder).filter((s) => {
    if (s.validUntil < today) return false;
    if (provenance.has(s.id)) return true;
    console.error("response row dropped", {
      category: "contract_violation",
      kind: "boat_schedule_provenance",
    });
    return false;
  });
  if (live.length === 0) {
    // Never a route detail without the provenance of what it shows.
    return {
      data: {
        data_available: false,
        reason: "schedule_invalid",
        local_date: today,
        valid_until: null,
        route,
      },
      validUntil,
    };
  }
  const tomorrow = addDays(today, 1);
  const days: RouteDay[] = [];
  for (let i = 0; i < ROUTE_DAYS; i++) {
    const date = addDays(today, i);
    const departures: RouteDay["departures"] = [];
    let exception = false;
    // One conversion per wall time on this date, however many schedules
    // share it (as nextDepartures does).
    const converted = new Map<string, Date | null>();
    for (const s of live) {
      if (date >= s.validFrom && date <= s.validUntil) {
        if (s.exceptions.some((e) => e.date === date)) exception = true;
      }
      for (const time of timesOnDate(s, date)) {
        let at = converted.get(time);
        if (at === undefined) {
          at = localInstant(date, time, zone);
          converted.set(time, at);
        }
        if (at === null) {
          console.error("departure skipped", {
            category: "nonexistent_local_time",
          });
          continue;
        }
        const departed = at.getTime() < now.getTime();
        if (!departed && at < validUntil) validUntil = at;
        departures.push({
          schedule_id: s.id,
          operator: s.operator,
          local_time: time,
          departs_at: at.toISOString(),
          departed,
        });
      }
    }
    departures.sort(
      (a, b) =>
        byText(a.departs_at, b.departs_at) ||
        byText(a.schedule_id, b.schedule_id),
    );
    days.push({
      local_date: date,
      weekday: weekdayOfDate(date),
      day: date === today ? "today" : date === tomorrow ? "tomorrow" : "later",
      exception,
      departures,
    });
  }
  return {
    data: {
      data_available: true,
      local_date: today,
      route,
      schedules: live.map(
        (s) =>
          schedulePayload(
            s,
            provenance.get(s.id),
            today,
          ) as BoatSchedulePayload,
      ),
      days,
    },
    validUntil,
  };
}
