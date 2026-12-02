/**
 * America/Belem clock arithmetic for tests.
 *
 * Failure class served: a test that reads the host timezone or `Date.now()`
 * and therefore passes in Belem but fails in CI (UTC) or on a contributor's
 * machine. Every helper here names the zone explicitly and never depends on
 * `process.env.TZ`.
 *
 * Belem is UTC-3 all year (Brazil dropped DST in 2019), but the conversion
 * goes through `Intl.DateTimeFormat` rather than a hard-coded -03:00, so the
 * same code stays honest if the zone rules ever change.
 */

export const BELEM_TIME_ZONE = "America/Belem";

const WALL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

type ClockParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
};

const PARTS_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: BELEM_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/**
 * Convert a Belem wall time ("YYYY-MM-DDTHH:mm", seconds optional) to the
 * exact `Date` instant, independent of the host zone. Throws on a malformed
 * or impossible value instead of silently returning `Invalid Date`, so a
 * typo in a fixture fails at the test that owns it.
 */
export function belemInstant(isoLocal: string): Date {
  const match = WALL_TIME.exec(isoLocal);
  if (!match) {
    throw new Error(
      `Invalid Belem wall time "${isoLocal}": expected YYYY-MM-DDTHH:mm`,
    );
  }
  const [, year, month, day, hour, minute, second = "0"] = match;
  const parts = {
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour: Number(hour),
    minute: Number(minute),
    second: Number(second),
  };
  assertRealWallTime(isoLocal, parts);

  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  // Two passes: the first assumes the UTC guess is in the same offset, the
  // second re-reads the offset at the candidate instant (covers a DST edge
  // even though Belem has none today).
  let instant = asUtc - zoneOffsetMs(new Date(asUtc));
  instant = asUtc - zoneOffsetMs(new Date(instant));
  return new Date(instant);
}

/** "YYYY-MM-DD" for the America/Belem calendar day of `date`. */
export function belemDateKey(date: Date): string {
  const { year, month, day } = belemParts(date);
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

/** Belem wall-clock components for `date`; useful for hour assertions. */
export function belemParts(date: Date): ClockParts {
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Cannot format an invalid Date in ${BELEM_TIME_ZONE}`);
  }
  const parts: Record<string, number> = {};
  for (const part of PARTS_FORMATTER.formatToParts(date)) {
    if (part.type !== "literal") {
      parts[part.type] = Number(part.value);
    }
  }
  return {
    year: parts.year as number,
    month: parts.month as number,
    day: parts.day as number,
    hour: parts.hour as number,
    minute: parts.minute as number,
  };
}

/** Offset (wall time minus UTC) of `instant` in Belem, in milliseconds. */
function zoneOffsetMs(instant: Date): number {
  const parts = belemPartsWithSeconds(instant);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - instant.getTime();
}

function belemPartsWithSeconds(instant: Date): ClockParts & { second: number } {
  const parts: Record<string, number> = {};
  for (const part of PARTS_FORMATTER.formatToParts(instant)) {
    if (part.type !== "literal") {
      parts[part.type] = Number(part.value);
    }
  }
  return {
    year: parts.year as number,
    month: parts.month as number,
    day: parts.day as number,
    hour: parts.hour as number,
    minute: parts.minute as number,
    second: parts.second as number,
  };
}

function assertRealWallTime(
  isoLocal: string,
  parts: ClockParts & { second: number },
): void {
  const { year, month, day, hour, minute, second } = parts;
  const inRange =
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= 31 &&
    hour >= 0 &&
    hour <= 23 &&
    minute >= 0 &&
    minute <= 59 &&
    second >= 0 &&
    second <= 59;
  const realDate =
    inRange && new Date(Date.UTC(year, month - 1, day)).getUTCDate() === day;
  if (!inRange || !realDate) {
    throw new Error(
      `Invalid Belem wall time "${isoLocal}": not a real calendar date`,
    );
  }
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}
