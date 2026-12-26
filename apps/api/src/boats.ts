// Pure boat-schedule logic (07-4b; legacy #64). No database, no clock: the
// caller passes the instant and the destination's IANA zone. Every day-level
// decision (validity window, weekday mask, exceptions, "today") is made on the
// LOCAL calendar date in that zone, never on the UTC date.
import { destinationDefinitions } from "@guia-la/core";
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
    }
  | {
      available: false;
      reason: "schedule_invalid";
      localDate: string;
      validUntil: null;
    };

/** Upper bound on schedule-day evaluations in one request. */
export const WORK_BUDGET = 100_000;

/** Most exceptions one schedule row may carry; more is a malformed row. */
export const MAX_EXCEPTIONS = 400;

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
    exceptions: z.array(exceptionSchema).max(MAX_EXCEPTIONS),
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
      second: "2-digit",
    });
    formatters.set(zone, f);
  }
  return f;
}

// The first formatter of an isolate loads the runtime's time zone data, about
// 15 ms of processing. Start-up time is not charged to a request, and the free
// plan allows a request 10 ms, so load every destination's zone here.
for (const { timeZone } of destinationDefinitions) {
  formatter(timeZone).formatToParts(0);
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

const DAY_MS = 86_400_000;

/**
 * The UTC instant at which the zone's wall clock reads date + time, or null
 * when that wall time does not exist (a DST gap). When the wall time happens
 * twice (a DST overlap) the EARLIER instant is returned.
 *
 * The candidate offsets are the zone's offsets a day before, at, and a day
 * after the wall time; each candidate instant is kept only if it reads back as
 * the wanted wall time, and the earliest survivor wins.
 */
export function localInstant(
  date: string,
  time: string,
  zone: string,
): Date | null {
  const wanted = wallAsUtc(date, time);
  const offsets = new Set<number>();
  for (const probe of [wanted - DAY_MS, wanted, wanted + DAY_MS]) {
    const p = localParts(new Date(probe), zone);
    offsets.add(wallAsUtc(p.date, p.time) - probe);
  }
  let best: number | null = null;
  for (const offset of offsets) {
    const instant = wanted - offset;
    const p = localParts(new Date(instant), zone);
    if (wallAsUtc(p.date, p.time) !== wanted) continue;
    if (best === null || instant < best) best = instant;
  }
  return best === null ? null : new Date(best);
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

/** How far around the instant the day's bounds are searched (about 26 h). */
const DAY_SEARCH_MS = 27 * 3_600_000;
/** Offset-change probes: closer than any real pair of transitions. */
const OFFSET_PROBE_MS = 30 * 60_000;
/**
 * Offset changes are found to the second: historical offsets carry seconds
 * (Africa/Monrovia was UTC-00:44:30 until 1972-01-07T00:44:30Z, when its date
 * changed), and a minute-rounded answer would be a cache deadline past it.
 */
const SECOND_MS = 1000;

/** The instant's wall clock read back as a UTC epoch (ms), to the second. */
function wallMs(at: Date, zone: string): number {
  const get: Record<string, string> = {};
  for (const p of formatter(zone).formatToParts(at)) get[p.type] = p.value;
  const hour = get.hour === "24" ? "00" : get.hour;
  return Date.UTC(
    Number(get.year),
    Number(get.month) - 1,
    Number(get.day),
    Number(hour),
    Number(get.minute),
    Number(get.second),
  );
}

/** The zone's UTC offset at an instant (ms), at second precision. */
function offsetAt(t: number, zone: string): number {
  const s = Math.floor(t / SECOND_MS) * SECOND_MS;
  return wallMs(new Date(s), zone) - s;
}

interface LocalSegment {
  start: number;
  end: number;
  offset: number;
}

/**
 * The window split at every UTC-offset change. Inside a segment the wall
 * clock (and so the local date) is linear in time, which makes the day's first
 * and last instants exact even where midnight is skipped or repeated.
 */
function localSegments(lo: number, hi: number, zone: string): LocalSegment[] {
  const from = Math.floor(lo / SECOND_MS) * SECOND_MS;
  const to = Math.ceil(hi / SECOND_MS) * SECOND_MS;
  const bounds = [from];
  let p = from;
  let off = offsetAt(p, zone);
  while (p < to) {
    const next = Math.min(p + OFFSET_PROBE_MS, to);
    if (offsetAt(next, zone) !== off) {
      let l = p;
      let h = next;
      while (h - l > SECOND_MS) {
        const m = l + Math.floor((h - l) / 2 / SECOND_MS) * SECOND_MS;
        if (m <= l) break;
        if (offsetAt(m, zone) === off) l = m;
        else h = m;
      }
      bounds.push(h);
      p = h;
      off = offsetAt(h, zone);
    } else {
      p = next;
    }
  }
  bounds.push(to);
  const segments: LocalSegment[] = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const start = bounds[i] as number;
    const end = bounds[i + 1] as number;
    if (end > start) {
      segments.push({ start, end, offset: offsetAt(start, zone) });
    }
  }
  return segments;
}

/**
 * The local day's first and last instants, derived from the date key itself:
 * the instants in the zone whose local calendar date is the date at `at`.
 * A skipped midnight (Asia/Kathmandu, 1 Jan 1986 starts at 00:15) and a
 * repeated hour (America/St_Johns, 31 Oct 2009 runs past 1 Nov 00:00 NDT)
 * both fall out of the segments instead of assuming midnight or 01:00.
 */
function localDayBounds(
  at: Date,
  zone: string,
): { start: number; end: number } {
  const t0 = at.getTime();
  const date = localParts(at, zone).date;
  const tomorrow = addDays(date, 1);
  const wantStart = wallAsUtc(date, "00:00");
  const wantEnd = wallAsUtc(tomorrow, "00:00");
  let start: number | null = null;
  let end: number | null = null;
  for (const seg of localSegments(
    t0 - DAY_SEARCH_MS,
    t0 + DAY_SEARCH_MS,
    zone,
  )) {
    const s = Math.max(seg.start, wantStart - seg.offset);
    const e = Math.min(seg.end, wantEnd - seg.offset);
    if (e <= s) continue;
    if (start === null || s < start) start = s;
    if (end === null || e > end) end = e;
  }
  if (start === null || end === null) {
    // The date was skipped in this window: keep a bounded, honest answer.
    const s = localInstant(date, "00:00", zone)?.getTime() ?? t0;
    const e = localInstant(tomorrow, "00:00", zone)?.getTime() ?? t0;
    return { start: s, end: Math.max(s, e) };
  }
  return { start, end };
}

/** The instant the local date first leaves the day: the day's last instant + 1. */
export function endOfLocalDay(at: Date, zone: string): Date {
  return new Date(localDayBounds(at, zone).end);
}

/** The local day's first instant: the first instant whose local date is the date. */
export function startOfLocalDay(at: Date, zone: string): Date {
  return new Date(localDayBounds(at, zone).start);
}

/**
 * The first instant strictly after `at` at which the local date may differ
 * from the date at `at`: the first date change in the day's own terms, or an
 * earlier UTC-offset change (a repeated hour can bring the same date back or
 * skip one). Conservative: it can be early, never late. It is always strictly
 * after `at`, even inside a repeated hour.
 */
export function nextLocalDateChange(at: Date, zone: string): Date {
  const t0 = at.getTime();
  const date = localParts(at, zone).date;
  const wantEnd = wallAsUtc(addDays(date, 1), "00:00");
  let best: number | null = null;
  const consider = (t: number) => {
    if (t > t0 && (best === null || t < best)) best = t;
  };
  for (const seg of localSegments(
    t0 - DAY_SEARCH_MS,
    t0 + DAY_SEARCH_MS,
    zone,
  )) {
    // A segment that starts after t0 starts at a UTC-offset change.
    if (seg.start > t0) consider(seg.start);
    if (seg.end <= t0) continue;
    // First instant in this segment whose local date differs from `date`.
    const boundary = wantEnd - seg.offset;
    if (boundary > Math.max(t0, seg.start) && boundary <= seg.end) {
      consider(boundary);
    }
  }
  if (best === null) {
    best = Math.max(t0 + 1, endOfLocalDay(at, zone).getTime());
  }
  return new Date(best);
}

/** A schedule with its exceptions indexed by local date, built once. */
interface Prepared {
  s: Schedule;
  byDate: Map<string, ScheduleException[]>;
}

function prepare(s: Schedule): Prepared {
  const byDate = new Map<string, ScheduleException[]>();
  for (const e of s.exceptions) {
    const list = byDate.get(e.date);
    if (list === undefined) byDate.set(e.date, [e]);
    else list.push(e);
  }
  return { s, byDate };
}

/** The local departure times of one schedule on one local date. */
function timesOn({ s, byDate }: Prepared, date: string): string[] {
  if (date < s.validFrom || date > s.validUntil) return [];
  let times =
    ((s.daysOfWeek >> weekdayBit(date)) & 1) === 1 ? s.departures : [];
  const todays = byDate.get(date) ?? [];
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
 * The local departure times of one schedule on one local date, validity
 * window, weekday mask and exceptions applied (08-3a route detail).
 */
export function timesOnDate(s: Schedule, date: string): string[] {
  return timesOn(prepare(s), date);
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
  const { date: today, time: nowTime } = localParts(at, zone);
  const latestEnd = () =>
    schedules.map((x) => x.validUntil).sort()[schedules.length - 1] as string;
  if (schedules.length > 0 && schedules.every((x) => x.validUntil < today)) {
    return {
      available: false,
      reason: "schedule_expired",
      localDate: today,
      validUntil: latestEnd(),
    };
  }
  const tomorrow = addDays(today, 1);
  const prepared = schedules.map(prepare);
  const out: Departure[] = [];
  let nextServiceDate: string | null = null;
  let work = 0;
  // No schedule can run before the earliest validFrom: jump straight there.
  const first = prepared.reduce(
    (m, p) => (p.s.validFrom < m ? p.s.validFrom : m),
    "9999-12-31",
  );
  let start = 0;
  while (start <= LOOKAHEAD_DAYS && addDays(today, start) < first) start++;
  let exhausted = false;
  scan: for (let i = start; i <= LOOKAHEAD_DAYS && prepared.length > 0; i++) {
    const date = addDays(today, i);
    // Past the horizon a listing is already settled; only a date is sought.
    if (i > HORIZON_DAYS && out.length > 0) break;
    const day: Departure[] = [];
    const candidates: { p: Prepared; time: string }[] = [];
    for (const p of prepared) {
      // One unit per schedule-day: a hard bound on the work of one request.
      if (work++ >= WORK_BUDGET) {
        exhausted = true;
        break scan;
      }
      for (const time of timesOn(p, date)) {
        // Times before the local clock on today are already gone.
        if (date === today && time < nowTime) continue;
        candidates.push({ p, time });
      }
    }
    // Local wall-time order is instant order within one zone and day, so
    // convert in that order and stop once the listing is full: a dense
    // timetable costs at most limit conversions, not one per departure.
    candidates.sort(
      (a, b) =>
        (a.time < b.time ? -1 : a.time > b.time ? 1 : 0) ||
        (a.p.s.id < b.p.s.id ? -1 : a.p.s.id > b.p.s.id ? 1 : 0),
    );
    {
      // One conversion per distinct wall time, however many schedules share it.
      const converted = new Map<string, Date | null>();
      for (const { p, time } of candidates) {
        if (day.length >= limit - out.length) break;
        let departsAt = converted.get(time);
        if (departsAt === undefined) {
          departsAt = localInstant(date, time, zone);
          converted.set(time, departsAt);
        }
        if (departsAt === null) {
          console.error("departure skipped", {
            category: "nonexistent_local_time",
          });
          continue;
        }
        if (departsAt < at) continue;
        day.push({
          scheduleId: p.s.id,
          routeFrom: p.s.routeFrom,
          routeTo: p.s.routeTo,
          operator: p.s.operator,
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
  if (exhausted && nextServiceDate === null) {
    // The budget cut the search short: never an empty "all clear".
    return {
      available: false,
      reason: "schedule_invalid",
      localDate: today,
      validUntil: null,
    };
  }
  if (
    out.length === 0 &&
    nextServiceDate === null &&
    schedules.length > 0 &&
    schedules.every((x) => x.validUntil <= today)
  ) {
    // The last valid day and the last boat has gone: nothing is coming.
    return {
      available: false,
      reason: "schedule_expired",
      localDate: today,
      validUntil: latestEnd(),
    };
  }
  return {
    available: true,
    localDate: today,
    departures: out,
    nextServiceDate,
  };
}
