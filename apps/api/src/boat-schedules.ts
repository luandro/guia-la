// Pure projections for the boat schedule list and route detail (08-3a). No
// database and no clock: the caller passes parsed schedules, their record
// provenance and the destination's local date. Every day-level decision
// (expired, current, upcoming, which exceptions still matter) is made here on
// the local calendar date, never on the client.
import type { BoatSchedulePayload, WeekdayCode } from "@guia-la/contracts";
import { WEEKDAY_CODES } from "@guia-la/contracts";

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
