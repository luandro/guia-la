// The daily cron of the tide ingest (07-9). One UTC cron can hold a local
// wall time only while the zone's UTC offset is constant, so the offset is
// sampled across months and years and a DST zone is rejected instead of
// silently drifting by an hour.
import { localParts } from "../boats";

/** The local time of the ingest run. The owner confirms it (human-todo). */
export const TIDE_INGEST_LOCAL = {
  zone: "America/Belem",
  time: "00:00",
} as const;

const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;

/** The zone's UTC offset in minutes at an instant (local wall clock - instant). */
function offsetMinutes(instant: number, zone: string): number {
  const p = localParts(new Date(instant), zone);
  const [y, m, d] = p.date.split("-").map(Number) as [number, number, number];
  const [hh, mm] = p.time.split(":").map(Number) as [number, number];
  return (Date.UTC(y, m - 1, d, hh, mm) - instant) / MINUTE_MS;
}

/**
 * "M H * * *" in UTC that fires at `local.time` in `local.zone` every day, or
 * a RangeError when the zone's offset is not constant over [fromYear, toYear]
 * (a single UTC cron cannot hold a local time across DST).
 */
export function dailyUtcCron(
  local: { zone: string; time: string },
  fromYear: number,
  toYear: number,
): string {
  const [hh, mm] = local.time.split(":").map(Number) as [number, number];
  if (!(hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59)) {
    throw new RangeError("invalid local time");
  }
  if (
    !Number.isInteger(fromYear) ||
    !Number.isInteger(toYear) ||
    fromYear > toYear
  ) {
    throw new RangeError("invalid years");
  }
  // Probe noon UTC on the 1st and 15th of every month: any real offset change
  // (DST or a zone reassignment) shows up between two of them.
  let offset: number | null = null;
  for (let year = fromYear; year <= toYear; year++) {
    for (let month = 0; month < 12; month++) {
      for (const day of [1, 15]) {
        const at = offsetMinutes(Date.UTC(year, month, day, 12), local.zone);
        if (offset === null) offset = at;
        else if (at !== offset) {
          throw new RangeError(
            "zone offset is not constant: a single UTC cron cannot hold a local time across DST",
          );
        }
      }
    }
  }
  const utcMinutes =
    (((hh * 60 + mm - (offset as number)) % DAY_MINUTES) + DAY_MINUTES) %
    DAY_MINUTES;
  if (!Number.isInteger(utcMinutes)) {
    throw new RangeError("zone offset is not a whole minute");
  }
  return `${utcMinutes % 60} ${Math.floor(utcMinutes / 60)} * * *`;
}

// Hardcoded so a cold start that only serves HTTP pays no Intl cost; the
// dailyUtcCron test above is the guard that this stays the computed value.
export const TIDE_INGEST_CRON = "0 3 * * *";

/** The UTC fire instants of a "M H * * *" expression over N days (test aid). */
export function dailyFireTimes(
  cron: string,
  fromUtcDate: string,
  days: number,
): Date[] {
  const match = /^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(cron.trim());
  if (match === null) throw new RangeError("invalid cron");
  const minute = Number(match[1]);
  const hour = Number(match[2]);
  if (minute > 59 || hour > 23) throw new RangeError("invalid cron");
  if (!Number.isInteger(days) || days < 0) throw new RangeError("invalid days");
  const start = Date.parse(fromUtcDate + "T00:00:00Z");
  if (!Number.isFinite(start)) throw new RangeError("invalid date");
  return Array.from(
    { length: days },
    (_, i) =>
      new Date(start + i * 86_400_000 + hour * 3_600_000 + minute * 60_000),
  );
}
