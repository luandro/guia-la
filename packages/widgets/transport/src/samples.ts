// Synthetic API payloads for stories and tests (08-3b). Every name is made
// up and marked synthetic; the shapes are the contracts' own types, so a
// contract change breaks these at typecheck.
import type {
  BoatData,
  BoatProvenanceData,
  BoatRouteData,
  BoatScheduleListData,
  BoatSchedulePayload,
  WeekdayCode,
} from "@guia-la/contracts";

const provenance = {
  source: "Synthetic River Line timetable",
  source_url: "https://example.org/synthetic-timetable",
  checked_at: "2026-11-01T12:00:00.000Z",
  license: "CC-BY-4.0",
};
const leg = {
  route_from: "Synthetic Pier A",
  route_to: "Synthetic Pier B",
  operator: "Synthetic River Line",
};

/** Sunday 09:00 in Belem: the next boats are today and tomorrow. */
export const nextToday: BoatProvenanceData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-06",
  departures: [
    {
      ...leg,
      ...provenance,
      schedule_id: "fx-boat-002",
      departs_at: "2026-12-06T17:00:00.000Z",
      local_date: "2026-12-06",
      local_time: "14:00",
      day: "today",
    },
    {
      ...leg,
      ...provenance,
      schedule_id: "fx-boat-001",
      departs_at: "2026-12-07T10:30:00.000Z",
      local_date: "2026-12-07",
      local_time: "07:30",
      day: "tomorrow",
    },
    {
      ...leg,
      ...provenance,
      schedule_id: "fx-boat-001",
      departs_at: "2026-12-08T10:30:00.000Z",
      local_date: "2026-12-08",
      local_time: "07:30",
      day: "later",
    },
  ],
  next_service_date: null,
};

/** After the last boat of the day: the first one listed is tomorrow's. */
export const nextTomorrow: BoatProvenanceData = {
  ...nextToday,
  departures: nextToday.departures.slice(1),
};

/** No boat in the listing horizon, but a later day has service. */
export const nextLaterService: BoatProvenanceData = {
  ...nextToday,
  departures: [],
  next_service_date: "2027-01-05",
};

/** Nothing scheduled at all. */
export const nextNone: BoatProvenanceData = {
  ...nextToday,
  departures: [],
  next_service_date: null,
};

export const nextExpired: BoatData = {
  data_available: false,
  reason: "schedule_expired",
  timezone: "America/Belem",
  local_date: "2027-03-01",
  departures: [],
  valid_until: "2026-12-31",
};

export const nextInvalid: BoatData = {
  data_available: false,
  reason: "schedule_invalid",
  timezone: "America/Belem",
  local_date: "2026-12-06",
  departures: [],
  valid_until: null,
};

const scheduleProvenance = provenance;
const weekday = {
  schedule_id: "fx-boat-001",
  operator: "Synthetic River Line",
  days: ["mon", "tue", "wed", "thu", "fri"],
  departures: ["07:30", "12:30", "17:30"],
  valid_from: "2026-01-05",
  valid_until: "2026-12-31",
  validity: "current",
  exceptions: [
    { date: "2026-12-25", kind: "cancelled" },
    { date: "2026-12-26", kind: "added", departures: ["09:00"] },
  ],
  ...scheduleProvenance,
} satisfies BoatSchedulePayload;
const summer = {
  ...weekday,
  schedule_id: "fx-boat-004",
  days: ["sat", "sun"],
  departures: ["08:00"],
  valid_from: "2027-01-01",
  valid_until: "2027-03-31",
  validity: "upcoming",
  exceptions: [],
} satisfies BoatSchedulePayload;
const routeAB = {
  route_id: "r-0123456789abcdef",
  route_from: "Synthetic Pier A",
  route_to: "Synthetic Pier B",
};

export const scheduleList: BoatScheduleListData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-06",
  routes: [
    { ...routeAB, schedules: [weekday, summer] },
    {
      route_id: "r-fedcba9876543210",
      route_from: "Synthetic Pier B",
      route_to: "Synthetic Pier A",
      schedules: [{ ...weekday, schedule_id: "fx-boat-003", exceptions: [] }],
    },
  ],
};
export const scheduleListEmpty: BoatScheduleListData = {
  ...scheduleList,
  routes: [],
};
export const scheduleListExpired: BoatScheduleListData = {
  data_available: false,
  reason: "schedule_expired",
  timezone: "America/Belem",
  local_date: "2027-03-01",
  valid_until: "2026-12-31",
};

const day = (
  local_date: string,
  weekdayCode: WeekdayCode,
  dayKind: "today" | "tomorrow" | "later",
  times: [string, string, boolean][],
  exception = false,
) => ({
  local_date,
  weekday: weekdayCode,
  day: dayKind,
  exception,
  departures: times.map(([local_time, departs_at, departed]) => ({
    schedule_id: "fx-boat-001",
    operator: "Synthetic River Line",
    local_time,
    departs_at,
    departed,
  })),
});

/** Monday 13:00 in Belem: the 07:30 and 12:30 boats have gone. */
export const routeDetail: BoatRouteData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-07",
  route: routeAB,
  schedules: [weekday],
  days: [
    day("2026-12-07", "mon", "today", [
      ["07:30", "2026-12-07T10:30:00.000Z", true],
      ["12:30", "2026-12-07T15:30:00.000Z", true],
      ["17:30", "2026-12-07T20:30:00.000Z", false],
    ]),
    day("2026-12-08", "tue", "tomorrow", [
      ["07:30", "2026-12-08T10:30:00.000Z", false],
    ]),
    day("2026-12-09", "wed", "later", [], true),
    day("2026-12-10", "thu", "later", [
      ["07:30", "2026-12-10T10:30:00.000Z", false],
    ]),
    day("2026-12-11", "fri", "later", [
      ["07:30", "2026-12-11T10:30:00.000Z", false],
    ]),
    day("2026-12-12", "sat", "later", []),
    day("2026-12-13", "sun", "later", []),
  ],
};
export const routeDetailExpired: BoatRouteData = {
  data_available: false,
  reason: "schedule_expired",
  timezone: "America/Belem",
  local_date: "2027-03-01",
  valid_until: "2026-12-31",
  route: routeAB,
};
