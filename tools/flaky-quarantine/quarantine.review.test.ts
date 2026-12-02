import { describe, expect, it } from "vitest";

import { main, parseArgs, scanSource } from "./quarantine.mjs";

/**
 * Review fixes for PR 05-10: focused tests always fail, code is parsed (not
 * pattern-masked), the whole skip API is covered, one marker guards exactly
 * one skip, and the date inputs are validated.
 */

const TODAY = "2026-12-02";
const MARK = "// quarantine: #7 since 2026-12-01 until 2026-12-08";
const kinds = (src: string, file = "a.test.ts") =>
  scanSource(src, file, TODAY).map((f) => f.kind);

describe("focused tests always fail", () => {
  it.each([
    "it.only('a', () => {});",
    "test.describe.only('a', () => {});",
    "fit('a', () => {});",
    "fdescribe('a', () => {});",
    "test.concurrent.only('a', async () => {});",
  ])("%s fails even with a valid marker above", (call) => {
    expect(kinds(call)).toContain("focused");
    expect(kinds(`${MARK}\n${call}`)).toContain("focused");
  });
});

describe("the source is parsed, so masking cannot be fooled", () => {
  it.each([
    ["regex with a quote", 'const r = /"/; it.skip("a", () => {});'],
    [
      "regex that looks like a block comment",
      "const r = /\\/*/; it.skip('a', () => {});",
    ],
    ["regex with a backtick", "const r = /`/; it.skip('a', () => {});"],
    [
      "template with a nested backtick",
      'const s = `${"`"}`;\nit.skip("a", () => {});',
    ],
  ])("finds a skip after %s", (_n, src) => {
    expect(kinds(src)).toEqual(["unannotated"]);
  });

  it("finds a skip after JSX text with an apostrophe", () => {
    const src = "const x = <Text>Don't</Text>;\nit.skip('a', () => {});\n";
    expect(kinds(src, "a.test.tsx")).toEqual(["unannotated"]);
  });

  it("still ignores skip words in strings, templates, comments and regexes", () => {
    const src = [
      'const a = "it.skip(1)";',
      "const b = `it.only(1)`;",
      "const c = /it.skip/;",
      "// it.skip(1)",
      "/* describe.only(1) */",
    ].join("\n");
    expect(kinds(src)).toEqual([]);
  });
});

describe("the whole skip API is covered, once per call", () => {
  it.each([
    "it.concurrent.skip('a', () => {});",
    "it.sequential.skip('a', () => {});",
    "describe.concurrent.skip('a', () => {});",
    "test.describe.serial.skip('a', () => {});",
    "it.runIf(false)('a', () => {});",
    "it.skipIf(true)('a', () => {});",
    "it.skip.each([1])('a', () => {});",
    "xit.each([1])('a', () => {});",
    "it\n  .skip('a', () => {});",
    "it('a', (ctx) => { ctx.skip(); });",
    "test('a', async ({ page }, testInfo) => { testInfo.skip(true, 'x'); });",
    "it('a', ({ skip }) => { skip(); });",
  ])("flags exactly one skip in %s", (src) => {
    expect(kinds(src)).toEqual(["unannotated"]);
  });

  it("does not flag it.each, it.todo or an unrelated .skip method", () => {
    const src = [
      "it.each([1])('a', () => {});",
      "it.todo('b');",
      "it('c', () => { parser.skip(); });",
    ].join("\n");
    expect(kinds(src)).toEqual([]);
  });

  it("accepts a marker above a split call", () => {
    expect(kinds(`${MARK}\nit\n  .skip('a', () => {});`)).toEqual([]);
  });
});

describe("one marker guards exactly one skip", () => {
  it("does not let an inline marker cover the next line's skip", () => {
    const src = `it.skip('a', () => {}); ${MARK}\nit.skip('b', () => {});`;
    const found = scanSource(src, "a.test.ts", TODAY);
    expect(found.map((f) => [f.kind, f.line])).toEqual([["unannotated", 2]]);
  });
  it("does not let one marker cover two skips on one line", () => {
    const src = `${MARK}\nit.skip('a', () => {}); it.skip('b', () => {});`;
    expect(kinds(src)).toEqual(["unannotated"]);
  });
});

describe("marker recognition", () => {
  it("ignores a prose comment that starts with the word", () => {
    expect(
      kinds("// Quarantine helper for flaky tests\nit('a', () => {});"),
    ).toEqual([]);
  });
  it("still catches a marker typed without the colon", () => {
    const src =
      "// quarantine #7 since 2026-12-01 until 2026-12-08\nit.skip('a', () => {});";
    expect(kinds(src)).toContain("malformed");
  });
  it("rejects issue #0", () => {
    const src =
      "// quarantine: #0 since 2026-12-01 until 2026-12-08\nit.skip('a', () => {});";
    expect(kinds(src)).toContain("malformed");
  });
});

describe("date input is validated", () => {
  it("scanSource throws on an invalid today instead of treating it as 1970", () => {
    expect(() =>
      scanSource("it('a', () => {});", "a.test.ts", "2026-02-31"),
    ).toThrow(/today/);
  });
  it("main exits 2 and says why", () => {
    const lines: string[] = [];
    expect(
      main({ root: ".", today: "nope", log: (l: string) => lines.push(l) }),
    ).toBe(2);
    expect(lines.join("\n")).toMatch(/today/);
  });
  it("parseArgs rejects a missing value and a bad date", () => {
    expect(() => parseArgs(["--today"], "2026-12-02")).toThrow(/--today/);
    expect(() => parseArgs(["--today", "2026-13-01"], "2026-12-02")).toThrow(
      /--today/,
    );
    expect(() => parseArgs(["--root"], "2026-12-02")).toThrow(/--root/);
    expect(parseArgs(["--today", "2026-12-05"], "2026-12-02").today).toBe(
      "2026-12-05",
    );
  });
});
