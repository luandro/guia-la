// The published tide table every launch loads, as rows for the API. The file
// beside this one copies the printed table line by line, time then height, so
// it can be read against the original. Nothing is converted but the notation.
import { tideTableOf } from "../../packages/contracts/src/tide-tables.ts";
import mosqueiro from "./tides/ilha-do-mosqueiro-2027.json" with { type: "json" };

interface TideTableFile {
  source: string;
  stationId: string;
  /** The day the copy was checked against the original. */
  checkedAt: string;
  /** The zone the table is printed in. */
  utcOffset: string;
  /** "0510 2,98 1104 0,96 ..." for each day of the year. */
  days: Record<string, string>;
}
interface Point {
  /** UTC epoch ms, as packages/db stores it. */
  at: number;
  height_m: number;
}
interface TideTable extends Omit<TideTableFile, "days"> {
  days: { date: string; points: Point[] }[];
}
export interface TideRow {
  /** The month the row holds: "2027-01". */
  month: string;
  stationId: string;
  source: string;
  fetchedAt: number;
  validFrom: number;
  /** Inclusive at second precision, as the database column. */
  validUntil: number;
  points: Point[];
}

const DAY_MS = 86_400_000;
const LINE = /^\d{4} \d,\d{2}(?: \d{4} \d,\d{2})*$/;

/** Read a table file, or say which day is wrong. */
export function parseTideTable(file: TideTableFile): TideTable {
  const year = Object.keys(file.days)[0]?.slice(0, 4);
  const days: TideTable["days"] = [];
  let last = 0;
  for (
    let day = Date.parse(`${year}-01-01T00:00:00Z`);
    new Date(day).toISOString().startsWith(`${year}-`);
    day += DAY_MS
  ) {
    const date = new Date(day).toISOString().slice(0, 10);
    const line = file.days[date];
    if (line === undefined || !LINE.test(line)) {
      throw new Error(`tide table: ${date} is missing or can't be read`);
    }
    const points = [...line.matchAll(/(\d\d)(\d\d) (\d),(\d\d)/g)].map(
      ([, hour, minute, metres, centimetres]) => ({
        at: Date.parse(`${date}T${hour}:${minute}:00${file.utcOffset}`),
        height_m: Number(`${metres}.${centimetres}`),
      }),
    );
    for (const { at } of points) {
      // Also refuses a time that doesn't exist, which is not a number.
      if (!(at > last)) throw new Error(`tide table: ${date} is out of order`);
      last = at;
    }
    days.push({ date, points });
  }
  return { ...file, days };
}

/** One row a month: the API reads a whole row to answer for one day. */
export function tideRows(table: TideTable): TideRow[] {
  const { source, stationId, checkedAt, utcOffset } = table;
  if (tideTableOf({ source, stationId }) === null) {
    throw new Error(
      `tide table: nobody is credited for ${source}/${stationId}`,
    );
  }
  const months = new Set(table.days.map(({ date }) => date.slice(0, 7)));
  return [...months].map((month) => {
    const days = table.days.filter(({ date }) => date.startsWith(month));
    const validFrom = Date.parse(`${month}-01T00:00:00${utcOffset}`);
    return {
      month,
      stationId,
      source,
      // Midday, so the day reads the same in every zone of Brazil.
      fetchedAt: Date.parse(`${checkedAt}T12:00:00Z`),
      validFrom,
      validUntil: validFrom + days.length * DAY_MS - 1000,
      points: days.flatMap(({ points }) => points),
    };
  });
}

/** The nearest station the Navy prints a table for (docs/runbooks/launch.md). */
export const COTIJUBA_TIDES = tideRows(parseTideTable(mosqueiro));
