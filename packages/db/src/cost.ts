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
  /**
   * Per owner: when this isolate first recorded work for it. It is the
   * collection instant of that flush, never a bucket day: a delayed cron run
   * can file a row for an earlier day.
   */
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

/**
 * One SQL token, classified the way SQLite's tokenizer classifies text
 * (tokenize.c): bare identifiers and keywords, quoted identifiers, string
 * literals, blob literals, numbers, bind parameters and punctuation.
 * Whitespace and comments produce no token.
 */
type TokenKind =
  "id" | "quoted" | "string" | "blob" | "number" | "variable" | "punct";

interface Token {
  kind: TokenKind;
  text: string;
  /** Opening quote of a quoted identifier: "...", `...` or [...]. */
  quote?: '"' | "`" | "[";
}

/** SQLite's whitespace (sqlite3Isspace). */
const isSpace = (ch: string | undefined): boolean =>
  ch === " " ||
  ch === "\t" ||
  ch === "\n" ||
  ch === "\v" ||
  ch === "\f" ||
  ch === "\r";

/**
 * What may start a whitespace token. \v is illegal there (tokenize.c's
 * aiClass) but still continues a run; the UTF-8 BOM reads as a space.
 */
const startsSpace = (ch: string): boolean => isSpace(ch) || ch === "\uFEFF";

const isDigit = (ch: string | undefined): boolean =>
  ch !== undefined && ch >= "0" && ch <= "9";

const isHexDigit = (ch: string | undefined): boolean =>
  ch !== undefined &&
  ((ch >= "0" && ch <= "9") ||
    (ch >= "a" && ch <= "f") ||
    (ch >= "A" && ch <= "F"));

const isLetter = (ch: string): boolean =>
  (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z");

/**
 * SQLite's IdChar: letters, digits, `_`, `$` and every non-ASCII character
 * (tokenize.c's sqlite3CtypeMap). `$` is allowed inside a name, never first.
 */
const isIdentPart = (ch: string | undefined): boolean =>
  ch !== undefined &&
  (isLetter(ch) || isDigit(ch) || ch === "_" || ch === "$" || ch >= "\u0080");

const isIdentStart = (ch: string | undefined): boolean =>
  ch !== undefined && (isLetter(ch) || ch === "_" || ch >= "\u0080");

/** A named refusal: the guard never guesses at a form it cannot read. */
const cannotRead = (text: string, at: number): Error =>
  new Error(
    `raw() guard cannot read ${JSON.stringify(text.slice(at, at + 12))}`,
  );

/** Length of the number token at `start`, or a refusal for a malformed one. */
function scanNumber(text: string, start: number): number {
  let i = start;
  if (
    text[i] === "0" &&
    (text[i + 1] === "x" || text[i + 1] === "X") &&
    isHexDigit(text[i + 2])
  ) {
    i += 2;
    while (isHexDigit(text[i])) i++;
  } else {
    if (text[i] === ".") i++; // .5 is a float
    while (isDigit(text[i])) i++;
    if (text[i] === ".") {
      i++;
      while (isDigit(text[i])) i++;
    }
    if (
      (text[i] === "e" || text[i] === "E") &&
      (isDigit(text[i + 1]) ||
        ((text[i + 1] === "+" || text[i + 1] === "-") && isDigit(text[i + 2])))
    ) {
      i += 2;
      while (isDigit(text[i])) i++;
    }
  }
  // 1x and 0x are one malformed token to SQLite, not a number then a name.
  if (isIdentPart(text[i])) throw cannotRead(text, start);
  return i;
}

/**
 * Length of the bind parameter at `start`: ?, ?NNN, :name, @name, #name or
 * $name, including SQLite's TCL-style $a::b(...) form.
 */
function scanVariable(text: string, start: number): number {
  let i = start + 1;
  if (text[start] === "?") {
    while (isDigit(text[i])) i++;
    return i;
  }
  let named = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (isIdentPart(ch)) {
      named++;
      i++;
    } else if (ch === "(" && named > 0) {
      // SQLite takes the whole parenthesized run as part of the parameter,
      // commas included: $a(1,2) is one token, not a projection list.
      i++;
      while (i < text.length && !isSpace(text[i]!) && text[i] !== ")") i++;
      if (text[i] !== ")") throw cannotRead(text, start);
      i++;
      break;
    } else if (ch === ":" && text[i + 1] === ":") {
      i += 2; // $a::b: the double colon stays inside the name
    } else {
      break;
    }
  }
  if (named === 0) throw cannotRead(text, start);
  return i;
}

/**
 * Splits SQL text into tokens, dropping whitespace and comments exactly as
 * SQLite's tokenizer does. A run it cannot classify (an unterminated quote or
 * comment, a stray `!` or `\`) is refused by name, never skipped.
 */
function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (startsSpace(ch)) {
      i++;
      while (isSpace(text[i])) i++;
    } else if (ch === "-" && text[i + 1] === "-") {
      const end = text.indexOf("\n", i + 2);
      i = end < 0 ? text.length : end + 1;
    } else if (ch === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) throw new Error("raw() guard: unterminated /* comment");
      i = end + 2;
    } else if (ch === "'" || ch === '"' || ch === "`") {
      let end = i + 1;
      for (; end < text.length; end++) {
        if (text[end] !== ch) continue;
        if (text[end + 1] === ch)
          end++; // a doubled quote is an escaped one
        else break;
      }
      if (end >= text.length) throw cannotRead(text, i);
      tokens.push(
        ch === "'"
          ? { kind: "string", text: text.slice(i, end + 1) }
          : { kind: "quoted", text: text.slice(i, end + 1), quote: ch },
      );
      i = end + 1;
    } else if (ch === "[") {
      const end = text.indexOf("]", i + 1);
      if (end < 0) throw cannotRead(text, i);
      tokens.push({ kind: "quoted", text: text.slice(i, end + 1), quote: "[" });
      i = end + 1;
    } else if ((ch === "x" || ch === "X") && text[i + 1] === "'") {
      // Blob literal: an even number of hex digits in single quotes.
      let end = i + 2;
      while (isHexDigit(text[end])) end++;
      if (text[end] !== "'" || (end - i - 2) % 2 !== 0) {
        throw cannotRead(text, i);
      }
      tokens.push({ kind: "blob", text: text.slice(i, end + 1) });
      i = end + 1;
    } else if (isDigit(ch) || (ch === "." && isDigit(text[i + 1]))) {
      const end = scanNumber(text, i);
      tokens.push({ kind: "number", text: text.slice(i, end) });
      i = end;
    } else if (
      ch === "?" ||
      ch === ":" ||
      ch === "@" ||
      ch === "#" ||
      ch === "$"
    ) {
      const end = scanVariable(text, i);
      tokens.push({ kind: "variable", text: text.slice(i, end) });
      i = end;
    } else if (isIdentStart(ch)) {
      let end = i + 1;
      while (isIdentPart(text[end])) end++;
      tokens.push({ kind: "id", text: text.slice(i, end) });
      i = end;
    } else if (ch === "!" && text[i + 1] === "=") {
      tokens.push({ kind: "punct", text: "!=" });
      i += 2;
    } else if ("()%&*+,-./;<=>|~".includes(ch)) {
      // Multi-character operators (||, <=, ->) need no grouping: only
      // parentheses and commas are structural to the projection scan.
      tokens.push({ kind: "punct", text: ch });
      i++;
    } else {
      throw cannotRead(text, i);
    }
  }
  return tokens;
}

/** Drops a leading DISTINCT or ALL noise word from a SELECT projection. */
function stripModifier(tokens: Token[]): Token[] {
  const first = tokens[0];
  if (first?.kind === "id") {
    const word = first.text.toLowerCase();
    if (word === "distinct" || word === "all") return tokens.slice(1);
  }
  return tokens;
}

/**
 * Refuses a wildcard however it is written: `*`, `t.*`, `t . *`, `"t".*`.
 * Its width is unknown, so the collapsed-object check could not see a loss.
 */
function refuseWildcard(item: Token[]): void {
  const last = item[item.length - 1];
  if (last?.text !== "*") return;
  const before = item[item.length - 2];
  if (item.length === 1 || before?.text === ".") {
    throw new Error("raw() guard does not support wildcard projections");
  }
}

/** Splits a projection list on its top-level comma tokens. */
function splitTopLevel(tokens: Token[]): Token[][] {
  const items: Token[][] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.kind !== "punct") continue;
    if (token.text === "(") depth++;
    else if (token.text === ")") depth--;
    else if (token.text === "," && depth === 0) {
      items.push(tokens.slice(start, i));
      start = i + 1;
    }
  }
  items.push(tokens.slice(start));
  return items;
}

/** Counts a projection list; a wildcard's width is unknown, so it is refused. */
function projectionItems(tokens: Token[]): number {
  const items = splitTopLevel(tokens);
  for (const item of items) {
    if (item.length === 0) {
      throw new Error("raw() guard: empty projection item");
    }
    refuseWildcard(item);
  }
  return items.length;
}

/**
 * Bracket-quoted identifiers are read by the tokenizer but not by this
 * scanner: refuse them by name.
 */
function refuseBrackets(tokens: Token[]): void {
  if (tokens.some((token) => token.quote === "[")) {
    throw new Error("raw() guard does not support bracket-quoted identifiers");
  }
}

/**
 * Clause words that end a SELECT's projection wherever they appear at top
 * level. SQLite reserves each: it accepts none as an alias or column name
 * unquoted (checked against the installed SQLite), so at top level it is
 * always the clause.
 */
const PROJECTION_CLAUSES = new Set([
  "from",
  "where",
  "group",
  "having",
  "order",
  "limit",
]);

/**
 * True when the WINDOW at token `at` is the clause, not a name. The clause is
 * `WINDOW <name> AS (`, exactly the lookahead SQLite's analyzeWindowKeyword
 * uses. SQLite does not reserve WINDOW, so `SELECT 1 AS window, 2` and
 * `SELECT window FROM t` use it as a name.
 */
function startsWindowClause(tokens: Token[], at: number): boolean {
  const name = tokens[at];
  if (
    name === undefined ||
    (name.kind !== "id" && name.kind !== "quoted" && name.kind !== "string")
  ) {
    return false;
  }
  const as = tokens[at + 1];
  if (as?.kind !== "id" || as.text.toLowerCase() !== "as") return false;
  return tokens[at + 2]?.text === "(";
}

/**
 * The index where a projection ends: its first top-level clause token, or the
 * token count. Reserved clause words end it anywhere; WINDOW only in clause
 * position, because SQLite accepts it as a name everywhere else.
 */
function projectionEnd(tokens: Token[], start: number): number {
  let depth = 0;
  for (let i = start; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.kind === "punct" && token.text === "(") depth++;
    else if (token.kind === "punct" && token.text === ")") depth--;
    else if (depth === 0 && token.kind === "id") {
      const word = token.text.toLowerCase();
      if (PROJECTION_CLAUSES.has(word)) return i;
      if (word === "window" && startsWindowClause(tokens, i + 1)) return i;
    }
  }
  return tokens.length;
}

/**
 * The index of the first top-level `word` token at or after `start`, or -1.
 * Only a bare identifier is a keyword: `:union` is a bind parameter and
 * "union" a quoted name. Only for words SQLite reserves everywhere (UNION,
 * INTERSECT, EXCEPT, RETURNING: checked against the installed SQLite, none is
 * accepted as an alias or column name unquoted).
 */
function findKeyword(tokens: Token[], word: string, start: number): number {
  let depth = 0;
  for (let i = start; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token.kind === "punct" && token.text === "(") depth++;
    else if (token.kind === "punct" && token.text === ")") depth--;
    else if (
      depth === 0 &&
      token.kind === "id" &&
      token.text.toLowerCase() === word
    ) {
      return i;
    }
  }
  return -1;
}

/**
 * How many values a statement projects, or a loud refusal for a form this
 * scanner does not read. all() rows are objects keyed by column name: two
 * projected columns that share a name collapse into one key, and the
 * positional raw() mapping would be short. Supported: a plain SELECT, and
 * INSERT/UPDATE/DELETE ... RETURNING (the forms this repository issues
 * through raw()). WITH, bracket-quoted identifiers, wildcards and compound
 * selects are refused by name instead of silently skipping the check.
 *
 * Exported for the differential test in cost.test.ts; the package entry does
 * not re-export it.
 */
export function projectionWidth(sql: string): number {
  const tokens = tokenize(sql);
  refuseBrackets(tokens);
  const lead =
    tokens[0]?.kind === "id" ? tokens[0].text.toLowerCase() : undefined;
  if (lead === "select") {
    for (const compound of ["union", "intersect", "except"]) {
      if (findKeyword(tokens, compound, 1) >= 0) {
        throw new Error("raw() guard does not support compound SELECT");
      }
    }
    const end = projectionEnd(tokens, 1);
    return projectionItems(stripModifier(tokens.slice(1, end)));
  }
  if (lead === "insert" || lead === "update" || lead === "delete") {
    const returning = findKeyword(tokens, "returning", 1);
    if (returning < 0) {
      throw new Error(
        `raw() guard does not support ${lead.toUpperCase()} without RETURNING`,
      );
    }
    return projectionItems(tokens.slice(returning + 1));
  }
  if (lead === "with") {
    throw new Error("raw() guard does not support WITH queries");
  }
  throw new Error(
    `raw() guard does not support ${
      lead === undefined ? "this statement" : lead.toUpperCase() + " statements"
    }`,
  );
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
        // Parsed before the statement runs: an unsupported form is refused
        // without executing it.
        const width = projectionWidth(sql);
        const result = await inner.all();
        add(result?.meta, 1);
        const first = result.results[0];
        if (
          first !== undefined &&
          Object.keys(first as object).length < width
        ) {
          // A plain Error, not a RangeError: routes map RangeError to 4xx.
          throw new Error(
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
 *
 * `bucket` is the instant the work is filed under and decides the row's day
 * (a cron event's scheduled time, so a delayed run still counts its day).
 * `collected` is when this isolate recorded it: retention and the owner's
 * collection start run on that clock, never on the bucket, so an old bucket
 * cannot bring an aged-out day back or move collection backwards.
 */
export function flushMeter(
  ledger: CostLedger,
  meter: RequestMeter,
  route: string,
  bucket: Date,
  collected: Date,
): void {
  // Validated before the flush flag: a bad route or instant is refused every time.
  const key = str(route, "route", 200);
  const day = utcDay(bucket);
  const nowDay = utcDay(collected);
  const recorded = meterState(meter);
  if (recorded.flushed) return;
  recorded.flushed = true;
  const state = ledgerState(ledger);
  // The collection clock only moves forward, and retention runs before the
  // write: a delayed flush of an aged-out day records nothing.
  if (state.clockDay === null || nowDay > state.clockDay) {
    state.clockDay = nowDay;
  }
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
    if (!state.since.has(owner)) state.since.set(owner, collected);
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
