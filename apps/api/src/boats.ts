// Stub: the red commit lands the shapes, the green commit the logic.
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
  daysOfWeek: number;
  departures: string[];
  exceptions: ScheduleException[];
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
const todo = (): never => {
  throw new Error("not implemented");
};
export const localParts: (
  at: Date,
  zone: string,
) => { date: string; time: string } = todo;
export const localInstant: (
  date: string,
  time: string,
  zone: string,
) => Date | null = todo;
export const endOfLocalDay: (at: Date, zone: string) => Date = todo;
export const parseSchedule: (row: unknown) => Schedule | null = todo;
export const nextDepartures: (
  schedules: Schedule[],
  at: Date,
  zone: string,
  limit: number,
) => BoatsResult = todo;
