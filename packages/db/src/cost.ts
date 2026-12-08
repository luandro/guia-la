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
  /** Per owner: the first instant something was recorded for it. */
  since: Map<string, Date>;
  /**
   * The newest UTC day any flush or dated read has seen. Retention is
   * measured from it and it never moves backward: a delayed cron flush of an
   * old scheduled day cannot bring that day back.
   */
  clockDay: string | null;
  maxEntries: number;
  keepDays: number;
}

interface MeterState {
  owners: Map<string, CostTotals>;
  flushed: boolean;
}

/** One isolate's ledger: opaque, its state lives in a WeakMap below. */
export interface CostLedger {
  readonly scope: "isolate";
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
 * A fresh ledger. Defaults: at most 5000 rows per destination, 32 days kept.
 * Both bounds are per owner, so one busy destination never evicts another's.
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
    since: new Map(),
    clockDay: null,
    maxEntries,
    keepDays,
  };
  const ledger: CostLedger = { scope: "isolate" };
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

/** Skips a quoted run starting at `i`; returns the index of its closing quote. */
function skipQuoted(text: string, i: number): number {
  const quote = text[i]!;
  for (i++; i < text.length; i++) {
    if (text[i] !== quote) continue;
    // A doubled quote is an escaped one, not the end.
    if (text[i + 1] === quote) i++;
    else return i;
  }
  return text.length;
}

/** Splits on top-level commas, ignoring commas inside parentheses or quotes. */
function splitTopLevel(text: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === "'" || ch === '"' || ch === "`") i = skipQuoted(text, i);
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === "," && depth === 0) {
      items.push(text.slice(start, i));
      start = i + 1;
    }
  }
  items.push(text.slice(start));
  return items;
}

/**
 * How many values a plain SELECT projects, or null when that cannot be told
 * (not a SELECT, or a wildcard whose width is unknown). all() rows are
 * objects keyed by column name: two projected columns that share a name
 * collapse into one key, and the positional raw() mapping would be short.
 */
function projectionWidth(sql: string): number | null {
  const text = sql.trim();
  if (!/^select\b/i.test(text)) return null;
  const start = "select".length;
  let depth = 0;
  let end = text.length;
  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === "'" || ch === '"' || ch === "`") i = skipQuoted(text, i);
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (
      depth === 0 &&
      /\s/.test(ch) &&
      /^\s*from\b/i.test(text.slice(i))
    ) {
      end = i;
      break;
    }
  }
  const items = splitTopLevel(text.slice(start, end));
  for (const item of items) {
    const t = item.trim();
    if (t === "*" || t.endsWith(".*")) return null;
  }
  return items.length;
}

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
  // Per handle, not per module: a statement prepared by another metered handle
  // is refused by batch(), even over the same binding.
  const wrapped = new WeakMap<object, RawStatement>();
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
  const wrap = (inner: RawStatement, sql: string): RawStatement => {
    const stmt: RawStatement = {
      bind: (...values) => wrap(inner.bind(...values), sql),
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
        const width = projectionWidth(sql);
        const first = result.results[0];
        if (
          width !== null &&
          first !== undefined &&
          Object.keys(first as object).length < width
        ) {
          throw new RangeError(
            "raw() lost a column: duplicate result names need explicit aliases",
          );
        }
        // D1's all() rows are objects in column order: values() restores the
        // positional rows raw() would have returned (drizzle does the same for
        // batch results).
        return result.results.map((row) => Object.values(row as object));
      },
      async first(column) {
        // Answered through all() to keep the read's metadata: D1's first()
        // reports none to us. Two differences from D1, neither reachable from
        // drizzle today: every row is read, not one, and a column that is not
        // in the row answers null where D1 would throw.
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
    prepare: (sql: string) => wrap(db.prepare(sql) as RawStatement, sql),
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
  bucket: Date,
  collected: Date = bucket,
): void {
  // RED stub: the bucket is still the collection clock. The green fix uses
  // `collected` for retention and collection start, `bucket` only as the day key.
  void collected;
  // Validated before the flush flag: a bad route is refused every time.
  const key = str(route, "route", 200);
  const day = utcDay(bucket);
  const recorded = meterState(meter);
  if (recorded.flushed) return;
  recorded.flushed = true;
  const state = ledgerState(ledger);
  // The collection clock only moves forward, and retention runs before the
  // write: a delayed flush of an aged-out day records nothing.
  if (state.clockDay === null || day > state.clockDay) state.clockDay = day;
  retain(state);
  if (day < cutoffOf(state)) return;
  for (const [owner, totals] of recorded.owners) {
    const id = owner + "\0" + day + "\0" + key;
    const row = state.entries.get(id);
    if (row === undefined) {
      if (!makeRoom(state, owner)) continue;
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
    if (!state.since.has(owner)) state.since.set(owner, bucket);
  }
}

/** The oldest day the retention window keeps, from the monotonic clock. */
function cutoffOf(state: LedgerState): string {
  return dayPlus(state.clockDay as string, -(state.keepDays - 1));
}

/**
 * Drops rows older than the retention window. Called on every flush and on
 * every dated report read, so an idle period cannot serve expired rows.
 */
function retain(state: LedgerState): void {
  if (state.clockDay === null) return;
  const cutoff = cutoffOf(state);
  for (const [id, row] of state.entries) {
    if (row.day < cutoff) state.entries.delete(id);
  }
}

function countOwner(state: LedgerState, owner: string): number {
  let n = 0;
  for (const row of state.entries.values()) if (row.owner === owner) n += 1;
  return n;
}

/**
 * Drops one owner's oldest day that is not the current one; false when only
 * the current day is left. Every call scans the map: bounded by the per-owner
 * cap, but an index is what a durable store buys (O1).
 */
function evictOldestDay(state: LedgerState, owner: string): boolean {
  let oldest: string | null = null;
  for (const row of state.entries.values()) {
    if (row.owner !== owner || row.day === state.clockDay) continue;
    if (oldest === null || row.day < oldest) oldest = row.day;
  }
  if (oldest === null) return false;
  for (const [id, row] of state.entries) {
    if (row.owner === owner && row.day === oldest) state.entries.delete(id);
  }
  return true;
}

/**
 * Makes room for one owner's new route key under its own cap: its oldest
 * non-current day goes first, and the key is refused when only the current
 * day is left (that day is never deleted). Existing keys keep counting.
 */
function makeRoom(state: LedgerState, owner: string): boolean {
  while (countOwner(state, owner) >= state.maxEntries) {
    if (!evictOldestDay(state, owner)) return false;
  }
  return true;
}

/** When collection first recorded something for `owner`, or null. */
export function readCostSince(ledger: CostLedger, owner: string): Date | null {
  return ledgerState(ledger).since.get(owner) ?? null;
}

/**
 * One owner's rows for a range, sorted by day then route. Owner is matched
 * exactly: another destination's rows are never in the answer. `at` is the
 * instant of the report: it advances the retention clock and drops expired
 * rows before answering.
 */
export function readCost(
  ledger: CostLedger,
  owner: string,
  range: CostRange,
  at?: Date,
): CostDay[] {
  const { from, to } = rangeOf(range);
  const state = ledgerState(ledger);
  if (at !== undefined) {
    const day = utcDay(at);
    if (state.clockDay === null || day > state.clockDay) state.clockDay = day;
    retain(state);
  }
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
