// Pure boat-schedule logic (07-4b; legacy #64). No database, no clock: the
// caller passes the instant and the destination's IANA zone. Every day-level
// decision (validity window, weekday mask, exceptions, "today") is made on the
// LOCAL calendar date in that zone, never on the UTC date.
import { z } from "zod";

export interface ScheduleException {
  date: string;
  kind: "added" | "cancelled";
  departures?: string[];
}
export interface Schedule {
  id: string;
  routeFrom: string;
  routeTo: string;
  operator: string;
  /** Bit 0 = Monday ... bit 6 = Sunday, read in the local day. */
  daysOfWeek: number;
  /** Local wall-time "HH:mm", ascending, unique. */
  departures: string[];
  exceptions: ScheduleException[];
  /** Inclusive local dates, "YYYY-MM-DD". */
  validFrom: string;
  validUntil: string;
}
export interface Departure {
  scheduleId: string;
  routeFrom: string;
  routeTo: string;
  operator: string;
  departsAt: Date;
  localDate: string;
  localTime: string;
  day: "today" | "tomorrow" | "later";
}
export type BoatsResult =
  | {
      available: true;
      localDate: string;
      departures: Departure[];
      nextServiceDate: string | null;
    }
  | {
      available: false;
      reason: "schedule_expired";
      localDate: string;
      validUntil: string;
    };

/** Upper bound on schedule-day evaluations in one request. */
export const WORK_BUDGET = 100_000;

/** Days listed after "today"; beyond this only next_service_date is given. */
export const HORIZON_DAYS = 14;
/** How far ahead a next service date is searched. */
export const LOOKAHEAD_DAYS = 366;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

function isDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return (
    t.getUTCFullYear() === y &&
    t.getUTCMonth() === m - 1 &&
    t.getUTCDate() === d
  );
}
const dateSchema = z.string().refine(isDate, "real YYYY-MM-DD date");
const timeSchema = z.string().regex(TIME);

const exceptionSchema = z
  .strictObject({
    date: dateSchema,
    kind: z.enum(["added", "cancelled"]),
    departures: z.array(timeSchema).min(1).optional(),
  })
  .refine((e) => e.kind !== "added" || e.departures !== undefined, {
    message: "an added date needs departures",
  });

const scheduleSchema = z
  .strictObject({
    id: z.string().min(1),
    routeFrom: z.string().min(1),
    routeTo: z.string().min(1),
    operator: z.string().min(1),
    daysOfWeek: z.int().min(1).max(127),
    departures: z.array(timeSchema).min(1),
    exceptions: z.array(exceptionSchema),
    validFrom: dateSchema,
    validUntil: dateSchema,
  })
  .refine((s) => s.validUntil >= s.validFrom, { message: "window reversed" });

const unique = (times: string[]) => [...new Set(times)].sort();

/**
 * A stored row becomes a Schedule or null. Null means the row is malformed
 * (the database checks only JSON types): it must not be served, because a
 * silently ignored exception could show a cancelled boat.
 */
export function parseSchedule(row: unknown): Schedule | null {
  const picked =
    typeof row === "object" && row !== null
      ? {
          id: (row as Record<string, unknown>).id,
          routeFrom: (row as Record<string, unknown>).routeFrom,
          routeTo: (row as Record<string, unknown>).routeTo,
          operator: (row as Record<string, unknown>).operator,
          daysOfWeek: (row as Record<string, unknown>).daysOfWeek,
          departures: (row as Record<string, unknown>).departures,
          exceptions: (row as Record<string, unknown>).exceptions,
          validFrom: (row as Record<string, unknown>).validFrom,
          validUntil: (row as Record<string, unknown>).validUntil,
        }
      : row;
  const parsed = scheduleSchema.safeParse(picked);
  if (!parsed.success) return null;
  return {
    ...parsed.data,
    departures: unique(parsed.data.departures),
    exceptions: parsed.data.exceptions.map((e) =>
      e.departures === undefined
        ? { date: e.date, kind: e.kind }
        : { date: e.date, kind: e.kind, departures: unique(e.departures) },
    ),
  };
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone);
  if (f === undefined) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    formatters.set(zone, f);
  }
  return f;
}

/** The local calendar date and wall time (minute) of an instant in a zone. */
export function localParts(
  at: Date,
  zone: string,
): { date: string; time: string } {
  const get: Record<string, string> = {};
  for (const p of formatter(zone).formatToParts(at)) get[p.type] = p.value;
  const hour = get.hour === "24" ? "00" : get.hour;
  return {
    date: get.year + "-" + get.month + "-" + get.day,
    time: hour + ":" + get.minute,
  };
}

function wallAsUtc(date: string, time: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [hh, mm] = time.split(":").map(Number) as [number, number];
  return Date.UTC(y, m - 1, d, hh, mm);
}

/**
 * The UTC instant at which the zone's wall clock reads date + time, or null
 * when that wall time does not exist (a DST gap). In an overlap the first
 * match is used. Converges in at most three steps for any real zone.
 */
export function localInstant(
  date: string,
  time: string,
  zone: string,
): Date | null {
  const wanted = wallAsUtc(date, time);
  let guess = wanted;
  for (let i = 0; i < 4; i++) {
    const p = localParts(new Date(guess), zone);
    const diff = wanted - wallAsUtc(p.date, p.time);
    if (diff === 0) return new Date(guess);
    guess += diff;
  }
  return null;
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** 0 = Monday ... 6 = Sunday, from the calendar date alone. */
function weekdayBit(date: string): number {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}

/** The next local midnight after the instant. */
export function endOfLocalDay(at: Date, zone: string): Date {
  const tomorrow = addDays(localParts(at, zone).date, 1);
  return (
    localInstant(tomorrow, "00:00", zone) ??
    localInstant(tomorrow, "01:00", zone) ??
    at
  );
}

/** The local departure times of one schedule on one local date. */
function timesOn(s: Schedule, date: string): string[] {
  if (date < s.validFrom || date > s.validUntil) return [];
  let times =
    ((s.daysOfWeek >> weekdayBit(date)) & 1) === 1 ? s.departures : [];
  const todays = s.exceptions.filter((e) => e.date === date);
  for (const e of todays) {
    if (e.kind !== "cancelled") continue;
    const gone = e.departures;
    times = gone === undefined ? [] : times.filter((t) => !gone.includes(t));
  }
  for (const e of todays) {
    if (e.kind === "added") times = unique([...times, ...(e.departures ?? [])]);
  }
  return times;
}

/**
 * The next departures at or after the instant, soonest first, at most limit.
 * Unavailable only when every schedule's window ended before the local day.
 */
export function nextDepartures(
  schedules: Schedule[],
  at: Date,
  zone: string,
  limit: number,
): BoatsResult {
  const today = localParts(at, zone).date;
  if (schedules.length > 0 && schedules.every((s) => s.validUntil < today)) {
    return {
      available: false,
      reason: "schedule_expired",
      localDate: today,
      validUntil: schedules.map((s) => s.validUntil).sort()[
        schedules.length - 1
      ] as string,
    };
  }
  const tomorrow = addDays(today, 1);
  const out: Departure[] = [];
  let nextServiceDate: string | null = null;
  for (let i = 0; i <= LOOKAHEAD_DAYS && schedules.length > 0; i++) {
    const date = addDays(today, i);
    const day: Departure[] = [];
    for (const s of schedules) {
      for (const time of timesOn(s, date)) {
        const departsAt = localInstant(date, time, zone);
        if (departsAt === null || departsAt < at) continue;
        day.push({
          scheduleId: s.id,
          routeFrom: s.routeFrom,
          routeTo: s.routeTo,
          operator: s.operator,
          departsAt,
          localDate: date,
          localTime: time,
          day:
            date === today ? "today" : date === tomorrow ? "tomorrow" : "later",
        });
      }
    }
    if (day.length === 0) continue;
    if (i > HORIZON_DAYS) {
      if (out.length === 0) nextServiceDate = date;
      break;
    }
    day.sort(
      (a, b) =>
        a.departsAt.getTime() - b.departsAt.getTime() ||
        (a.scheduleId < b.scheduleId
          ? -1
          : a.scheduleId > b.scheduleId
            ? 1
            : 0),
    );
    for (const d of day) if (out.length < limit) out.push(d);
    if (out.length >= limit) break;
  }
  return {
    available: true,
    localDate: today,
    departures: out,
    nextServiceDate,
  };
}
