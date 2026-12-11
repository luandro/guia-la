// SQL text scanning for the D1 stand-in (see d1.ts). One pass over the text,
// skipping comments and quoted text, that rejects what D1 rejects, splits
// statements and counts parameter slots.

export const d1Error = (message: string) => new Error(`D1_ERROR: ${message}`);

const TX_WORDS = new Set([
  "begin",
  "commit",
  "end",
  "rollback",
  "savepoint",
  "release",
]);
// The stand-in needs none of these, and D1 restricts them. PRAGMA foreign_keys
// in particular must not switch enforcement off (D1 keeps it on).
const BANNED_WORDS = new Set(["pragma", "attach", "detach"]);
const NO_TX =
  "interactive transactions are not supported by D1 (BEGIN, COMMIT, ROLLBACK, SAVEPOINT, RELEASE); use batch() for atomic writes";
const NO_PRAGMA =
  "PRAGMA, ATTACH and DETACH are not supported (D1 restricts them; foreign_keys always stays on)";

export interface Scanned {
  /** Text of each statement, comments inside the segment included. */
  statements: string[];
  /** Comment-only segments, kept so exec() can size-check all executed text. */
  extra: string[];
  /** Highest parameter index, as sqlite3_bind_parameter_count reports it. */
  slots: number;
}

// SQLite treats every non-ASCII character as an identifier character.
const WORD = /^[A-Za-z_\u0080-\uFFFF][A-Za-z0-9_$\u0080-\uFFFF]*/;

export function scan(sql: string): Scanned {
  const statements: string[] = [];
  const extra: string[] = [];
  let slots = 0;
  let segStart = 0;
  let started = false;
  let lead: string[] = []; // first three tokens of the statement ("" = not a word)
  let count = 0;
  let isTrigger = false;
  let inBody = false;
  let caseDepth = 0;
  let prevSemi = false; // previous token inside a trigger body was ";"

  const end = (at: number) => {
    // Keep the original text: the size check must see what SQLite receives.
    const text = sql.slice(segStart, at);
    if (text.trim()) (started ? statements : extra).push(text);
    segStart = at + 1;
    started = false;
    lead = [];
    count = 0;
    isTrigger = false;
    inBody = false;
    caseDepth = 0;
    prevSemi = false;
  };
  // Called for every token; word is lowercase, or "" for a non-word token.
  const token = (word: string) => {
    if (count === 0 && TX_WORDS.has(word)) throw d1Error(NO_TX);
    if (BANNED_WORDS.has(word)) throw d1Error(NO_PRAGMA);
    count++;
    if (lead.length < 3) lead.push(word);
    // Trigger mode only for CREATE [TEMP|TEMPORARY] TRIGGER at the start, never
    // because "trigger" appears as an identifier later in the statement.
    if (!isTrigger && lead[0] === "create") {
      isTrigger =
        lead[1] === "trigger" ||
        (/^temp(orary)?$/.test(lead[1] ?? "") && lead[2] === "trigger");
    }
  };

  let i = 0;
  while (i < sql.length) {
    const c = sql[i] as string;
    const d = sql[i + 1];
    if (c === "-" && d === "-") {
      const e = sql.indexOf("\n", i);
      i = e < 0 ? sql.length : e + 1;
    } else if (c === "/" && d === "*") {
      const e = sql.indexOf("*/", i + 2);
      i = e < 0 ? sql.length : e + 2;
    } else if (
      c === " " ||
      c === "\t" ||
      c === "\n" ||
      c === "\f" ||
      c === "\r" ||
      c === "\uFEFF"
    ) {
      // SQLite whitespace is these five plus U+FEFF (BOM, CC_BOM in tokenize.c)
      // at a token start; inside a word it stays an identifier character
      // (WORD consumes it). Every other character (U+00A0, \v, U+2028, ...) is
      // an identifier character or an illegal token.
      i++;
    } else if (c === ";" && !inBody) {
      end(i);
      i++;
    } else {
      started = true;
      const wasSemi = prevSemi;
      prevSemi = c === ";";
      if (c === "'" || c === '"' || c === "`" || c === "[") {
        const close = c === "[" ? "]" : c;
        i++;
        while (i < sql.length) {
          if (sql[i] !== close) i++;
          else if (close !== "]" && sql[i + 1] === close) i += 2;
          else break;
        }
        i++;
        token("");
      } else if (/[A-Za-z_\u0080-\uFFFF]/.test(c)) {
        const word = WORD.exec(sql.slice(i))?.[0] as string;
        i += word.length;
        const w = word.toLowerCase();
        token(w);
        if (isTrigger) {
          const bodyAt = lead[1] === "trigger" ? 3 : 4; // after the trigger name
          if (!inBody && w === "begin" && count > bodyAt) inBody = true;
          else if (inBody && w === "case") caseDepth++;
          else if (inBody && w === "end") {
            // END closes the trigger only at a statement boundary, so an
            // "end" column (SET end = 1) does not.
            if (caseDepth > 0) caseDepth--;
            else if (wasSemi) inBody = false;
          }
        }
      } else if (/[0-9]/.test(c)) {
        i += /^[0-9][\w.]*/.exec(sql.slice(i))?.[0].length ?? 1;
        token("");
      } else if (c === "?") {
        const digits = /^[0-9]+/.exec(sql.slice(i + 1))?.[0] ?? "";
        slots = digits ? Math.max(slots, Number(digits)) : slots + 1;
        i += 1 + digits.length;
        token("");
      } else if (
        (c === ":" || c === "@" || c === "$") &&
        /[A-Za-z0-9_$\u0080-\uFFFF]/.test(d ?? "")
      ) {
        // Inferred from the Workers binding docs, which only show ? and ?N: D1
        // binds positionally, so every named form (:x, @x, $x, and digit-led
        // names such as :1, @2, $3x) is rejected rather than half-supported.
        throw d1Error(
          "named parameters (:name, @name, $name) are not supported; bind positionally with ? or ?N",
        );
      } else {
        i++;
        token("");
      }
    }
  }
  end(sql.length);
  return { statements, extra, slots };
}
