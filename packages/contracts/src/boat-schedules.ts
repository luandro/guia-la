// Boat schedule list and route detail payloads (08-3a). A route is one
// (route_from, route_to) pair; its schedules are the published timetables
// that serve it. Every "which day" decision (validity, weekday, exceptions,
// today, departed) is the server's, made in the destination's zone: the
// client renders these values and does no date arithmetic (legacy #64).
import { z } from "zod";

import { slugSchema } from "./destination";
import { successEnvelopeSchema } from "./envelope";

const LOCAL_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const localTimeSchema = z.string().regex(LOCAL_TIME);

/** Local weekday codes, Monday first, as the days mask reads them. */
export const WEEKDAY_CODES = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;
export const weekdaySchema = z.enum(WEEKDAY_CODES);
export type WeekdayCode = z.infer<typeof weekdaySchema>;

/**
 * A route's id: "r-" and 16 lowercase hex digits, derived by the server from
 * the route's endpoints. Opaque to clients; stable while the names are.
 */
export const routeIdSchema = z.string().regex(/^r-[0-9a-f]{16}$/);

/** How many days the route detail lists, today included. */
export const ROUTE_DAYS = 7;

const provenanceShape = {
  source: z.string().min(1),
  source_url: z.url(),
  checked_at: z.iso.datetime(),
  license: z.string().min(1),
};

export const scheduleExceptionSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    date: z.iso.date(),
    kind: z.literal("cancelled"),
    /** Absent: the whole day is cancelled. Present: only these times. */
    departures: z.array(localTimeSchema).min(1).optional(),
  }),
  z.strictObject({
    date: z.iso.date(),
    kind: z.literal("added"),
    departures: z.array(localTimeSchema).min(1),
  }),
]);

/**
 * One published timetable. Expired schedules are never listed; `validity`
 * says whether it runs on today's local date window or starts later.
 * `exceptions` lists only today's and later dates.
 */
export const boatScheduleSchema = z.strictObject({
  schedule_id: z.string().min(1),
  operator: z.string().min(1),
  days: z
    .array(weekdaySchema)
    .min(1)
    .max(7)
    .refine((d) => new Set(d).size === d.length, "unique weekdays"),
  departures: z.array(localTimeSchema).min(1),
  valid_from: z.iso.date(),
  valid_until: z.iso.date(),
  validity: z.enum(["current", "upcoming"]),
  exceptions: z.array(scheduleExceptionSchema),
  ...provenanceShape,
});
export type BoatSchedulePayload = z.infer<typeof boatScheduleSchema>;

export const boatRouteRefSchema = z.strictObject({
  route_id: routeIdSchema,
  route_from: z.string().min(1),
  route_to: z.string().min(1),
});

const unavailableShape = {
  data_available: z.literal(false),
  reason: z.enum(["schedule_expired", "schedule_invalid"]),
  timezone: z.string().min(1),
  local_date: z.iso.date(),
  /** Local date the latest schedule ended, when known. */
  valid_until: z.iso.date().nullable(),
};

export const boatScheduleListParamsSchema = z.strictObject({
  slug: slugSchema,
});
/** No query keys: the local day comes only from the server clock. */
export const boatScheduleListQuerySchema = z.strictObject({});

/** GET /boats/schedules: every route with its current and upcoming schedules. */
export const boatScheduleListDataSchema = z.discriminatedUnion(
  "data_available",
  [
    z.strictObject({
      data_available: z.literal(true),
      timezone: z.string().min(1),
      local_date: z.iso.date(),
      routes: z.array(
        boatRouteRefSchema.extend({
          schedules: z.array(boatScheduleSchema).min(1),
        }),
      ),
    }),
    z.strictObject(unavailableShape),
  ],
);
export type BoatScheduleListData = z.infer<typeof boatScheduleListDataSchema>;
export const boatScheduleListResponseSchema = successEnvelopeSchema(
  boatScheduleListDataSchema,
);

export const boatRouteParamsSchema = z.strictObject({
  slug: slugSchema,
  routeId: routeIdSchema,
});
export const boatRouteQuerySchema = z.strictObject({});

/** One departure on one listed day. `departed` is true once it has left. */
export const routeDepartureSchema = z.strictObject({
  schedule_id: z.string().min(1),
  operator: z.string().min(1),
  local_time: localTimeSchema,
  departs_at: z.iso.datetime(),
  departed: z.boolean(),
});

/**
 * One local day of service on the route, exceptions applied. An empty
 * `departures` is an honest "no service that day". `exception` is true when
 * an added or cancelled date changed that day's timetable.
 */
export const routeDaySchema = z.strictObject({
  local_date: z.iso.date(),
  weekday: weekdaySchema,
  day: z.enum(["today", "tomorrow", "later"]),
  exception: z.boolean(),
  departures: z.array(routeDepartureSchema),
});

/** GET /boats/routes/:routeId: the route, its schedules and the next week. */
export const boatRouteDataSchema = z.discriminatedUnion("data_available", [
  z.strictObject({
    data_available: z.literal(true),
    timezone: z.string().min(1),
    local_date: z.iso.date(),
    route: boatRouteRefSchema,
    schedules: z.array(boatScheduleSchema).min(1),
    days: z.array(routeDaySchema).min(1).max(ROUTE_DAYS),
  }),
  z.strictObject({
    ...unavailableShape,
    /**
     * Null only for schedule_invalid when the read was cut at the row cap
     * before the route was found: the server cannot name it honestly.
     */
    route: boatRouteRefSchema.nullable(),
  }),
]);
export type BoatRouteData = z.infer<typeof boatRouteDataSchema>;
export const boatRouteResponseSchema =
  successEnvelopeSchema(boatRouteDataSchema);
