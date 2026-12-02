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

/**
 * Supported wall-time years: from 1990, Belem has had a constant -03:00 offset
 * (its last offset change was the end of DST in 1989), so every accepted wall
 * time is unambiguous. Before that, historical DST and LMT offsets make a wall
 * time ambiguous or nonexistent, which a test helper should not try to resolve.
 * 2999 keeps the accepted years at four digits. `Date.UTC`'s 0-99 remapping is
 * outside this range by construction.
 */
export const BELEM_MIN_YEAR = 1990;
export const BELEM_MAX_YEAR = 2999;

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
 * exact `Date` instant, independent of the host zone. Throws on a malformed,
 * out-of-range or impossible value instead of silently returning `Invalid
 * Date` or a different local time, so a typo in a fixture fails at the test
 * that owns it.
 *
 * Supported years are 1990-2999 (`BELEM_MIN_YEAR`/`BELEM_MAX_YEAR`): from 1990
 * Belem has a constant -03:00 offset, so every wall time maps to exactly one
 * instant. Earlier years contain DST transitions that made some wall times
 * ambiguous or nonexistent, which is why they are rejected by range. The
 * second offset pass and the round-trip check below are a safety net for the
 * case where the zone rules change; inside 1990-2999 they always agree with
 * the first pass, so no test can make them matter.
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
  if (parts.year < BELEM_MIN_YEAR || parts.year > BELEM_MAX_YEAR) {
    throw new Error(
      `Invalid Belem wall time "${isoLocal}": year must be within 1990-2999`,
    );
  }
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
  // second re-reads the offset at the candidate instant. Inside 1990-2999 the
  // offset is a constant -03:00, so the second pass always returns the same
  // instant; it only matters if the zone rules ever gain a transition, which
  // no test can reach today.
  let instant = asUtc - zoneOffsetMs(new Date(asUtc));
  instant = asUtc - zoneOffsetMs(new Date(instant));
  const converted = new Date(instant);
  assertExistingWallTime(isoLocal, parts, converted);
  return converted;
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

/**
 * Safety net for a wall time the zone skipped (an offset transition moved the
 * clock forward over it): formatting the converted instant must give back
 * exactly the requested wall time, seconds included. Inside the supported
 * 1990-2999 range Belem has no offset transitions, so this check cannot fail
 * and no test can reach it; it exists only in case the zone rules change.
 */
function assertExistingWallTime(
  isoLocal: string,
  requested: ClockParts & { second: number },
  instant: Date,
): void {
  const actual = belemPartsWithSeconds(instant);
  const sameWallTime =
    actual.year === requested.year &&
    actual.month === requested.month &&
    actual.day === requested.day &&
    actual.hour === requested.hour &&
    actual.minute === requested.minute &&
    actual.second === requested.second;
  if (!sameWallTime) {
    throw new Error(
      `Invalid Belem wall time "${isoLocal}": ${BELEM_TIME_ZONE} does not exist in that local time (offset transition gap)`,
    );
  }
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, "0");
}
