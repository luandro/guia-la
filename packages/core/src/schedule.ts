import { z } from "zod";

import { isCalendarDate } from "./domain";

/**
 * Boat-schedule and tide-series fixture contracts (Phase 05, PR 05-3).
 *
 * These are data shapes only: they validate the synthetic JSON under
 * packages/fixtures/<destination>/ so a malformed fixture fails at the
 * fixture test instead of at a widget. Scheduling and tide *logic* is Phase
 * 08 and lives elsewhere:
 *
 * - `packages/core/src/transport.ts` -> `nextDeparture`
 * - `packages/core/src/tides.ts` -> `resolveTideDay`
 *
 * Both are exported by `@guia-la/core` when Phase 08 lands them; the trap
 * index (docs/quality/traps.md) pins that contract, and the absence guards
 * under packages/testing/regressions fail as soon as either export appears.
 */

/** Local weekday names used by a boat schedule's validity mask. */
export const WEEKDAYS = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;

export type Weekday = (typeof WEEKDAYS)[number];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** "2026-12-31T21:30": a local wall time; never a UTC instant. */
const LOCAL_WALL_TIME = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const LOCAL_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const isoDateSchema = z
  .string()
  .regex(ISO_DATE, "YYYY-MM-DD")
  .refine(isCalendarDate, "real calendar date");

const localTimeSchema = z.string().regex(LOCAL_TIME, "HH:mm local time");

const localWallTimeSchema = z
  .string()
  .regex(LOCAL_WALL_TIME, "YYYY-MM-DDTHH:mm local wall time")
  .refine((value) => isCalendarDate(value.slice(0, 10)), "real calendar date");

const fixtureId = (kind: "boat" | "tide") =>
  z
    .string()
    .regex(new RegExp(`^fx-${kind}-\\d{3}$`), `fixture id fx-${kind}-NNN`);

/**
 * One boat schedule: a route with a weekday mask, one or more local
 * departure times, and the validity window in which the mask applies.
 *
 * The legacy #64 failure class is data with a weekday mask and an expired
 * validity window: a next-boat implementation that reads only the clock picks
 * a departure from a window that has ended or from a day the boat does not
 * run. `departures` is ascending so the fixture has one obvious answer.
 */
export const boatScheduleSchema = z
  .object({
    id: fixtureId("boat"),
    route: z.object({
      from: z.string().min(1),
      to: z.string().min(1),
    }),
    operator: z.string().min(1),
    days: z.array(z.enum(WEEKDAYS)).min(1),
    departures: z.array(localTimeSchema).min(1),
    validFrom: isoDateSchema,
    validUntil: isoDateSchema,
    timeZone: z.literal("America/Belem"),
    source: z.literal("synthetic"),
  })
  .superRefine((schedule, ctx) => {
    if (schedule.validUntil < schedule.validFrom) {
      ctx.addIssue({
        code: "custom",
        path: ["validUntil"],
        message: "validUntil must not precede validFrom",
      });
    }
    if (new Set(schedule.days).size !== schedule.days.length) {
      ctx.addIssue({
        code: "custom",
        path: ["days"],
        message: "weekday mask must not repeat a day",
      });
    }
    if (new Set(schedule.departures).size !== schedule.departures.length) {
      ctx.addIssue({
        code: "custom",
        path: ["departures"],
        message: "departures must not repeat a time",
      });
    }
    const ascending = [...schedule.departures].sort().join();
    if (ascending !== schedule.departures.join()) {
      ctx.addIssue({
        code: "custom",
        path: ["departures"],
        message: "departures must be in ascending HH:mm order",
      });
    }
  });

export type BoatSchedule = z.infer<typeof boatScheduleSchema>;

/** One high or low water observation at an America/Belem local wall time. */
export const tidePointSchema = z.object({
  at: localWallTimeSchema,
  heightM: z.number().min(-1).max(5),
  kind: z.enum(["high", "low"]),
});

export type TidePoint = z.infer<typeof tidePointSchema>;

/**
 * A tide series crossing an arbitrary span, ordered by local wall time.
 *
 * The legacy #62 failure class is a series whose date key is computed in UTC:
 * 21:30 on 31 December in Belem is already 00:30 UTC on 1 January, so a UTC
 * key reports the wrong local tide day. The fixture under
 * packages/fixtures/cotijuba/tides.json contains that exact local time on the
 * year boundary.
 */
export const tideSeriesSchema = z
  .object({
    id: fixtureId("tide"),
    station: z.string().min(1),
    timeZone: z.literal("America/Belem"),
    source: z.literal("synthetic"),
    points: z.array(tidePointSchema).min(2),
  })
  .superRefine((series, ctx) => {
    for (let index = 1; index < series.points.length; index += 1) {
      const previous = series.points[index - 1];
      const point = series.points[index];
      if (previous && point && point.at <= previous.at) {
        ctx.addIssue({
          code: "custom",
          path: ["points", index, "at"],
          message: "points must be in strictly ascending local order",
        });
      }
    }
  });

export type TideSeries = z.infer<typeof tideSeriesSchema>;

function uniqueFixtureIds<T extends { id: string }>(
  rows: T[],
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    if (seen.has(row.id)) {
      ctx.addIssue({
        code: "custom",
        path: [index, "id"],
        message: `duplicate fixture id "${row.id}"`,
      });
    }
    seen.add(row.id);
  });
}

/** A boats.json file: at least one schedule, unique ids. */
export const boatScheduleFileSchema = z
  .array(boatScheduleSchema)
  .min(1)
  .superRefine(uniqueFixtureIds);

/** A tides.json file: at least one series, unique ids. */
export const tideSeriesFileSchema = z
  .array(tideSeriesSchema)
  .min(1)
  .superRefine(uniqueFixtureIds);
