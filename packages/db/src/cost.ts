// Per-destination cost counting (07-12): a metered D1 handle fed by every
// statement a destination-scoped repository runs, and a bounded in-memory
// ledger per isolate that the admin cost route reads.
//
// Nothing here is durable: an isolate's ledger dies with it, so the answer
// says scope "isolate" and a durable store is an owner item (docs/human-todo.md
// O1). Only forDestination builds a metered handle, and only the owner it
// unwrapped from the caller's DestinationId is ever recorded: the ledger is a
// tenancy boundary, not a global counter.
import { str } from "./d1";
import type { D1Like } from "./d1";

export interface CostTotals {
  queries: number;
  rowsRead: number;
  rowsWritten: number;
}
export interface CostDay {
  /** UTC calendar day, YYYY-MM-DD. */
  day: string;
  /** The route pattern, never the requested path. */
  route: string;
  requests: number;
  queries: number;
  rowsRead: number;
  rowsWritten: number;
}
/** YYYY-MM-DD, UTC, inclusive at both ends. */
export interface CostRange {
  from: string;
  to: string;
}

/** A ledger row plus the owner it belongs to (never leaves this module). */
interface Entry extends CostDay {
  owner: string;
}

interface LedgerState {
  entries: Map<string, Entry>;
  since: Date | null;
  maxEntries: number;
  keepDays: number;
}

interface MeterState {
  owners: Map<string, CostTotals>;
  flushed: boolean;
}

/** One isolate's ledger: opaque, with only the collection start exposed. */
export interface CostLedger {
  readonly since: Date | null;
}

const ledgerStates = new WeakMap<CostLedger, LedgerState>();
const meterStates = new WeakMap<RequestMeter, MeterState>();

const DAY_MS = 86_400_000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_MAX_ENTRIES = 5000;
const DEFAULT_KEEP_DAYS = 32;
const MAX_RANGE_DAYS = 31;

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** The UTC calendar day of an instant, YYYY-MM-DD. */
export function utcDay(at: Date): string {
  const ms = at instanceof Date ? at.getTime() : NaN;
  if (!Number.isFinite(ms)) throw new RangeError("invalid instant");
  const d = new Date(ms);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** The day `offset` days from `day` (UTC days are a fixed length). */
function dayPlus(day: string, offset: number): string {
  return utcDay(new Date(dayOf(day) + offset * DAY_MS));
}

/** Epoch ms of a real YYYY-MM-DD day; 2026-02-30 is refused, not normalized. */
function dayOf(day: string): number {
  if (typeof day !== "string" || !DAY_RE.test(day)) {
    throw new RangeError("invalid day");
  }
  const ms = Date.parse(day + "T00:00:00.000Z");
  if (!Number.isFinite(ms) || utcDay(new Date(ms)) !== day) {
    throw new RangeError("invalid day");
  }
  return ms;
}

/** Validates a range: real days, from <= to, at most 31 days inclusive. */
function rangeOf(range: CostRange): { from: string; to: string } {
  const from = dayOf(range?.from);
  const to = dayOf(range?.to);
  if (from > to) throw new RangeError("from must not be after to");
  if ((to - from) / DAY_MS > MAX_RANGE_DAYS - 1) {
    throw new RangeError("range is longer than " + MAX_RANGE_DAYS + " days");
  }
  return { from: range.from, to: range.to };
}

function ledgerState(ledger: CostLedger): LedgerState {
  const state = ledgerStates.get(ledger);
  if (state === undefined) throw new TypeError("not a CostLedger");
  return state;
}

function meterState(meter: RequestMeter): MeterState {
  const state = meterStates.get(meter);
  if (state === undefined) throw new TypeError("not a RequestMeter");
  return state;
}

/**
 * A fresh ledger. Defaults: at most 5000 rows kept, 32 days of them.
 * `since` is the instant collection first recorded something, or null.
 */
export function createCostLedger(
  opts: { maxEntries?: number; keepDays?: number } = {},
): CostLedger {
  const maxEntries = opts.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const keepDays = opts.keepDays ?? DEFAULT_KEEP_DAYS;
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) {
    throw new RangeError("invalid maxEntries");
  }
  if (!Number.isSafeInteger(keepDays) || keepDays < 1 || keepDays > 3650) {
    throw new RangeError("invalid keepDays");
  }
  const state: LedgerState = {
    entries: new Map(),
    since: null,
    maxEntries,
    keepDays,
  };
  const ledger = {
    get since(): Date | null {
      return state.since;
    },
  };
  ledgerStates.set(ledger, state);
  return ledger;
}

/** The process-wide ledger: what a context without its own reads and writes. */
export const ISOLATE_LEDGER: CostLedger = createCostLedger();

/** One request's counts, per owner. Opaque: only metered() and flushMeter() read it. */
export class RequestMeter {
  constructor() {
    meterStates.set(this, { owners: new Map(), flushed: false });
  }
}

const finite = (v: unknown): number =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;

interface MetaLike {
  rows_read?: unknown;
  rows_written?: unknown;
}

interface RawResult<T = unknown> {
  results: T[];
  meta?: MetaLike;
}

/** The D1 prepared-statement surface the meter wraps (a structural subset). */
interface RawStatement {
  bind(...values: unknown[]): RawStatement;
  all<T = unknown>(): Promise<RawResult<T>>;
  run<T = unknown>(): Promise<RawResult<T>>;
  raw(opts?: { columnNames?: boolean }): Promise<unknown[]>;
  first<T = unknown>(column?: string): Promise<T | null>;
}

/** metered statement -> the statement it wraps, so batch() can unwrap them. */
const wrapped = new WeakMap<object, RawStatement>();

/**
 * The db handle of one destination's repository: every statement it prepares
 * is counted into `meter` under `owner`. `raw()` is answered through `all()`,
 * because D1's raw() rows carry no metadata (drizzle maps selects through it).
 */
export function metered(
  db: D1Like,
  owner: string,
  meter: RequestMeter,
): D1Like {
  const state = meterState(meter);
  const add = (meta: MetaLike | undefined, queries: number): void => {
    let totals = state.owners.get(owner);
    if (totals === undefined) {
      totals = { queries: 0, rowsRead: 0, rowsWritten: 0 };
      state.owners.set(owner, totals);
    }
    totals.queries += queries;
    totals.rowsRead += finite(meta?.rows_read);
    totals.rowsWritten += finite(meta?.rows_written);
  };
  const wrap = (inner: RawStatement): RawStatement => {
    const stmt: RawStatement = {
      bind: (...values) => wrap(inner.bind(...values)),
      async all<T = unknown>(): Promise<RawResult<T>> {
        const result = (await inner.all()) as RawResult<T>;
        add(result?.meta, 1);
        return result;
      },
      async run<T = unknown>(): Promise<RawResult<T>> {
        const result = (await inner.run()) as RawResult<T>;
        add(result?.meta, 1);
        return result;
      },
      async raw(opts) {
        // Real D1 would return the column names as a first row; drizzle never
        // asks, and the meter's mapping could not keep them apart from data.
        if (opts?.columnNames) {
          throw new RangeError("raw({ columnNames }) is not metered");
        }
        const result = await inner.all();
        add(result?.meta, 1);
        // D1's all() rows are objects in column order: values() restores the
        // positional rows raw() would have returned (drizzle does the same for
        // batch results).
        return result.results.map((row) => Object.values(row as object));
      },
      async first(column) {
        const result = await inner.all();
        add(result?.meta, 1);
        const row = result.results[0];
        if (row === undefined) return null;
        const value =
          column === undefined ? row : (row as Record<string, unknown>)[column];
        return (value ?? null) as never;
      },
    };
    wrapped.set(stmt, inner);
    return stmt;
  };
  return {
    prepare: (sql: string) => wrap(db.prepare(sql) as RawStatement),
    async batch(statements: never[]) {
      const inner = (statements as unknown as object[]).map((stmt) => {
        const original = wrapped.get(stmt);
        if (original === undefined) {
          throw new TypeError(
            "the cost meter got a statement it did not prepare",
          );
        }
        return original;
      });
      const results = (await db.batch(inner as never[])) as
        RawResult[] | undefined;
      // One batch call is one query; each result carries its own meta.
      add(undefined, 1);
      for (const result of results ?? []) add(result?.meta, 0);
      return results;
    },
  } as D1Like;
}

/**
 * Records one request's meter into the ledger under `route`: one request per
 * owner the meter ran a statement for, plus its counts. A second flush of the
 * same meter does nothing; a meter that ran nothing records nothing.
 */
export function flushMeter(
  ledger: CostLedger,
  meter: RequestMeter,
  route: string,
  at: Date,
): void {
  // Validated before the flush flag: a bad route is refused every time.
  const key = str(route, "route", 200);
  const day = utcDay(at);
  const meter_ = meterState(meter);
  if (meter_.flushed) return;
  meter_.flushed = true;
  const state = ledgerState(ledger);
  for (const [owner, totals] of meter_.owners) {
    const id = owner + "\0" + day + "\0" + key;
    const row = state.entries.get(id);
    if (row === undefined) {
      state.entries.set(id, {
        owner,
        day,
        route: key,
        requests: 1,
        queries: totals.queries,
        rowsRead: totals.rowsRead,
        rowsWritten: totals.rowsWritten,
      });
    } else {
      row.requests += 1;
      row.queries += totals.queries;
      row.rowsRead += totals.rowsRead;
      row.rowsWritten += totals.rowsWritten;
    }
  }
  // The collection start is the first instant something was recorded.
  if (state.since === null && meter_.owners.size > 0) state.since = at;
  evict(state, day);
}

/** Drops days older than keepDays, then whole oldest days over maxEntries. */
function evict(state: LedgerState, today: string): void {
  const cutoff = dayPlus(today, -(state.keepDays - 1));
  let removed = false;
  for (const [id, row] of state.entries) {
    if (row.day < cutoff) {
      state.entries.delete(id);
      removed = true;
    }
  }
  while (state.entries.size > state.maxEntries) {
    let oldest = "";
    for (const row of state.entries.values()) {
      if (oldest === "" || row.day < oldest) oldest = row.day;
    }
    for (const [id, row] of state.entries) {
      if (row.day === oldest) state.entries.delete(id);
    }
    removed = true;
  }
  if (!removed) return;
  const days = [...state.entries.values()].map((row) => row.day).sort();
  state.since =
    days.length === 0 ? null : new Date(days[0]! + "T00:00:00.000Z");
}

/** When collection started for one owner, or null. (RED stub: not per owner.) */
export function readCostSince(ledger: CostLedger, _owner: string): Date | null {
  void _owner;
  return ledgerState(ledger).since;
}

/**
 * One owner's rows for a range, sorted by day then route. Owner is matched
 * exactly: another destination's rows are never in the answer.
 */
export function readCost(
  ledger: CostLedger,
  owner: string,
  range: CostRange,
  _at?: Date,
): CostDay[] {
  void _at;
  const { from, to } = rangeOf(range);
  const state = ledgerState(ledger);
  return [...state.entries.values()]
    .filter((row) => row.owner === owner && row.day >= from && row.day <= to)
    .sort((a, b) =>
      a.day === b.day
        ? a.route < b.route
          ? -1
          : a.route > b.route
            ? 1
            : 0
        : a.day < b.day
          ? -1
          : 1,
    )
    .map(({ day, route, requests, queries, rowsRead, rowsWritten }) => ({
      day,
      route,
      requests,
      queries,
      rowsRead,
      rowsWritten,
    }));
}
