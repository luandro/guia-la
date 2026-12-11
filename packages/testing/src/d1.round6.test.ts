import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

import { scan } from "./d1-sql";

// Round 3 senior review of unit 07-0a: the scanner must tokenize like SQLite.
// Differential checks against real node:sqlite over every BMP code point
// (surrogates excluded) plus astral samples.

const db = new DatabaseSync(":memory:");
const prepares = (sql: string): boolean => {
  try {
    db.prepare(sql);
    return true;
  } catch {
    return false;
  }
};
const execs = (sql: string): boolean => {
  try {
    db.exec(sql);
    return true;
  } catch {
    return false;
  }
};
const scanError = (sql: string): string => {
  try {
    scan(sql);
    return "";
  } catch (e) {
    return String(e);
  }
};

const chars: string[] = [];
for (let cp = 1; cp < 0x10000; cp++) {
  if (cp >= 0xd800 && cp <= 0xdfff) continue;
  chars.push(String.fromCodePoint(cp));
}
for (const cp of [0x10000, 0x1f600, 0x10ffff])
  chars.push(String.fromCodePoint(cp));
const hex = (c: string) =>
  "U+" + (c.codePointAt(0) as number).toString(16).padStart(4, "0");

// Each case below probes ~65k code points against real SQLite: about 1 s
// on an idle 8-core machine, but past vitest's 5 s default under parallel
// load (T318). The budget changes timing only, never what is asserted.
describe("scanner follows the SQLite tokenizer", { timeout: 30_000 }, () => {
  it("skips exactly the characters SQLite treats as whitespace", () => {
    // ';' is excluded: it ends a statement either way.
    const wrong = chars
      .filter((c) => c !== ";")
      .filter((c) => {
        // Probe inside an identifier and at a token boundary: U+FEFF is
        // whitespace only at a token start.
        const sqliteWs =
          execs(`SELECT 1 AS x${c}FROM sqlite_master`) ||
          (c === String.fromCodePoint(0xfeff) &&
            execs(`SELECT 1 AS x ${c}FROM sqlite_master`));
        const scannerWs = /interactive transactions/.test(
          scanError(`${c}BEGIN`),
        );
        return sqliteWs !== scannerWs;
      })
      .map(hex);
    expect(wrong).toEqual([]);
  });

  it.each([":", "@", "$"])(
    "rejects %s followed by every character that makes SQLite see a variable",
    (p) => {
      const wrong = chars
        .filter((c) => prepares(`SELECT ${p}${c}`))
        .filter((c) => !/named parameters/.test(scanError(`SELECT ${p}${c}`)))
        .map(hex);
      expect(wrong).toEqual([]);
    },
  );

  it.each(["AS a", "AS "])(
    "accepts identifiers SQLite accepts after '%s'",
    (lead) => {
      const wrong = chars
        .filter((c) => c !== "," && c !== ";")
        .filter((c) => prepares(`SELECT 1 ${lead}${c}$b`))
        .filter((c) => scanError(`SELECT 1 ${lead}${c}$b`) !== "")
        .map(hex);
      expect(wrong).toEqual([]);
    },
  );
});

describe("U+FEFF at a token boundary is whitespace (SQLite CC_BOM)", () => {
  const B = String.fromCodePoint(0xfeff);
  const trig = "TRIGGER t AFTER INSERT ON x BEGIN SELECT 1; END";

  it("rejects BEGIN after a leading or mid-statement BOM", () => {
    for (const sql of [`${B}BEGIN`, `SELECT 1; ${B}BEGIN`, `  ${B}BEGIN`]) {
      expect(scanError(sql), sql).toMatch(/interactive transactions/);
    }
  });

  it("keeps a BOM-prefixed CREATE TRIGGER body as one statement", () => {
    db.exec("CREATE TABLE IF NOT EXISTS x(a)");
    for (const sql of [
      `${B}CREATE ${trig}`,
      `${B}CREATE TEMP ${B}${trig}`,
      `CREATE ${B}${trig}`,
    ]) {
      expect(prepares(sql), sql).toBe(true);
      const r = scan(sql);
      expect(r.statements.length, sql).toBe(1);
    }
  });

  it("still treats a BOM inside an identifier as an identifier char", () => {
    expect(scanError(`SELECT 1 AS a${B}b`)).toBe("");
    expect(scanError(`a${B}BEGIN`)).toBe("");
  });
});
