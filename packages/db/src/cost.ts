// RED COMMIT STUB (07-12): the shape of the cost module, fail-closed.
// metered() counts nothing, flushMeter() records nothing and readCost()
// refuses: the tests written against this must fail on their assertions.
import type { D1Like } from "./d1";

export interface CostTotals {
  queries: number;
  rowsRead: number;
  rowsWritten: number;
}
export interface CostDay {
  day: string;
  route: string;
  requests: number;
  queries: number;
  rowsRead: number;
  rowsWritten: number;
}
export interface CostRange {
  from: string;
  to: string;
}
export interface CostLedger {
  readonly since: Date | null;
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** The UTC calendar day of an instant, YYYY-MM-DD. */
export function utcDay(at: Date): string {
  const ms = at instanceof Date ? at.getTime() : NaN;
  if (!Number.isFinite(ms)) throw new RangeError("invalid instant");
  const d = new Date(ms);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function createCostLedger(
  opts: { maxEntries?: number; keepDays?: number } = {},
): CostLedger {
  void opts;
  return { since: null };
}

export const ISOLATE_LEDGER: CostLedger = createCostLedger();

export class RequestMeter {}

export function metered(
  db: D1Like,
  owner: string,
  meter: RequestMeter,
): D1Like {
  void owner;
  void meter;
  return db;
}

export function flushMeter(
  ledger: CostLedger,
  meter: RequestMeter,
  route: string,
  at: Date,
): void {
  void ledger;
  void meter;
  void route;
  void at;
}

export function readCost(
  ledger: CostLedger,
  owner: string,
  range: CostRange,
): CostDay[] {
  void ledger;
  void owner;
  void range;
  throw new Error("cost not implemented");
}
