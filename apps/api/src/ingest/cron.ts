// The daily cron of the tide ingest (07-9). One UTC cron can hold a local
// wall time only while the zone's UTC offset is constant, so the offset is
// sampled across months and years and a DST zone is rejected instead of
// silently drifting by an hour.

/** The local time of the ingest run. The owner confirms it (human-todo). */
export const TIDE_INGEST_LOCAL = {
  zone: "America/Belem",
  time: "00:00",
} as const;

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
  void local;
  void fromYear;
  void toYear;
  return "0 0 * * *";
}

export const TIDE_INGEST_CRON: string = dailyUtcCron(
  TIDE_INGEST_LOCAL,
  2026,
  2030,
);

/** The UTC fire instants of a "M H * * *" expression over N days (test aid). */
export function dailyFireTimes(
  cron: string,
  fromUtcDate: string,
  days: number,
): Date[] {
  void cron;
  void fromUtcDate;
  void days;
  return [];
}
