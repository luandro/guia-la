import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  main,
  scanRoot,
  scanSource,
  quarantineRecords,
} from "./quarantine.mjs";

/**
 * Flaky-test quarantine expiry (Phase 05, PR 05-10).
 *
 * The protocol (docs/quality/flaky-protocol.md) says a quarantine lasts at
 * most 7 days and an expired one fails the run. Prose cannot do that, so
 * this tool scans test files. Each fixture is one failure class.
 */

const TODAY = "2026-12-02";
const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}.fixture`, import.meta.url), "utf8");
const scan = (name: string) =>
  scanSource(fixture(name), `${name}.test.ts`, TODAY);

describe("scanSource", () => {
  it("accepts annotated skips and treats it.todo as pending, not a skip", () => {
    expect(scan("valid")).toEqual([]);
  });

  it("fails an expired quarantine, naming the issue and the date", () => {
    const [f, ...rest] = scan("expired");
    expect(rest).toEqual([]);
    expect(f.kind).toBe("expired");
    expect(f.line).toBe(3);
    expect(f.message).toMatch(/#103/);
    expect(f.message).toMatch(/2026-11-27/);
  });

  it("fails a marker with no linked issue", () => {
    const kinds = scan("missing-issue").map((f) => f.kind);
    expect(kinds).toContain("missing-issue");
    // The skip is not protected by a broken marker.
    expect(kinds).toContain("unannotated");
  });

  it("fails every bare skip, only and x-prefixed test", () => {
    const found = scan("bare-skip");
    expect(found.map((f) => [f.kind, f.line])).toEqual([
      ["unannotated", 3],
      ["focused", 4],
      ["unannotated", 5],
    ]);
  });

  it("fails malformed markers: no since, window over 7 days, impossible date", () => {
    const found = scan("malformed");
    expect(
      found.filter((f) => f.kind === "malformed").map((f) => f.line),
    ).toEqual([3, 6, 9]);
    expect(found.find((f) => f.line === 6)?.message).toMatch(/7 days/);
  });

  it("fails an orphan marker that guards no skip", () => {
    const [f] = scan("orphan");
    expect(f.kind).toBe("orphan");
    expect(f.line).toBe(3);
  });

  it("ignores skip words in comments, strings and templates", () => {
    expect(scan("ignored")).toEqual([]);
  });

  it("accepts a quarantine that expires today and rejects it a day later", () => {
    const src =
      "// quarantine: #9 since 2026-12-01 until 2026-12-02\nit.skip('a', () => {});\n";
    expect(scanSource(src, "a.test.ts", "2026-12-02")).toEqual([]);
    expect(scanSource(src, "a.test.ts", "2026-12-03")[0].kind).toBe("expired");
  });

  it("rejects a since date in the future", () => {
    const src =
      "// quarantine: #9 since 2026-12-05 until 2026-12-06\nit.skip('a', () => {});\n";
    expect(scanSource(src, "a.test.ts", TODAY)[0].kind).toBe("malformed");
  });

  it("catches playwright test.skip, test.fixme and test.describe.only", () => {
    const src = [
      "test.skip('a', async () => {});",
      "test.fixme('b', async () => {});",
      "test.describe.only('c', () => {});",
      "it.skipIf(true)('d', () => {});",
    ].join("\n");
    expect(scanSource(src, "a.spec.ts", TODAY)).toHaveLength(4);
  });
});

describe("scanRoot and main", () => {
  let dir: string;
  const put = (rel: string, text: string) => {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "quarantine-"));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("scans test and spec files only, and skips node_modules and .worktrees", () => {
    put("a/bad.test.ts", "it.skip('x', () => {});\n");
    put("a/bad.spec.tsx", "it.only('x', () => {});\n");
    put("a/helper.ts", "it.skip('not a test file', () => {});\n");
    put("node_modules/p/bad.test.ts", "it.skip('x', () => {});\n");
    put(".worktrees/w/bad.test.ts", "it.skip('x', () => {});\n");
    const files = scanRoot(dir, TODAY)
      .map((f) => f.file)
      .sort();
    expect(files).toEqual(["a/bad.spec.tsx", "a/bad.test.ts"]);
  });

  it("main exits 1 and prints file:line for a finding, 0 when clean", () => {
    put("a/ok.test.ts", "it.todo('later');\n");
    const lines: string[] = [];
    expect(
      main({ root: dir, today: TODAY, log: (l: string) => lines.push(l) }),
    ).toBe(0);
    put("a/bad.test.ts", "\nit.skip('x', () => {});\n");
    expect(
      main({ root: dir, today: TODAY, log: (l: string) => lines.push(l) }),
    ).toBe(1);
    expect(lines.join("\n")).toMatch(/a\/bad\.test\.ts:2: unannotated/);
  });
});

describe("this repository", () => {
  it("has no bare skip and no expired quarantine", () => {
    const root = fileURLToPath(new URL("../../", import.meta.url));
    const today = new Date().toISOString().slice(0, 10);
    expect(scanRoot(root, today)).toEqual([]);
  }, 60_000);
});

describe("quarantine records", () => {
  it("includes enclosing literal suite titles in the full name", () => {
    const src = [
      "describe('A', () => {",
      "  describe('nested', () => {",
      "    // quarantine: #101 since 2026-12-01 until 2026-12-08",
      "    it.skip('retry', () => {});",
      "  });",
      "});",
    ].join("\n");
    const [record] = quarantineRecords(src, "a.test.ts", TODAY);
    expect(record.fullName).toBe("A nested retry");
  });

  it("omits the full name when an enclosing suite title is not literal", () => {
    const src = [
      "describe('A', () => {",
      "  describe(suiteName, () => {",
      "    // quarantine: #101 since 2026-12-01 until 2026-12-08",
      "    it.skip('retry', () => {});",
      "  });",
      "});",
    ].join("\n");
    const [record] = quarantineRecords(src, "a.test.ts", TODAY);
    expect(record).toBeDefined();
    expect(record).not.toHaveProperty("fullName");
  });

  it("exports structural suite titles only when every enclosing title is literal", () => {
    const literal = [
      "describe('A', () => {",
      "  describe('nested', () => {",
      "    // quarantine: #101 since 2026-12-01 until 2026-12-08",
      "    it.skip('retry', () => {});",
      "  });",
      "});",
    ].join("\n");
    const dynamic = literal.replace("describe('nested'", "describe(suiteName");
    const [literalRecord] = quarantineRecords(literal, "a.test.ts", TODAY);
    const [dynamicRecord] = quarantineRecords(dynamic, "a.test.ts", TODAY);
    expect(literalRecord.suites).toEqual(["A", "nested"]);
    expect(dynamicRecord).toBeDefined();
    expect(dynamicRecord).not.toHaveProperty("suites");
  });

  it("exports only valid, used markers with literal test titles", () => {
    const src = [
      "// quarantine: #101 since 2026-12-01 until 2026-12-08",
      "it.skip('flaky one', () => {});",
      "it.skip('flaky two', () => {}); // quarantine: #102 since 2026-12-02 until 2026-12-09",
      "// quarantine: #103 since 2026-11-01 until 2026-11-02",
      "it.skip('expired', () => {});",
      "// quarantine: #104 since 2026-12-01 until 2026-12-08",
      "it.skip(variable, () => {});",
      "// quarantine: #105 since 2026-12-01 until 2026-12-08",
    ].join("\n");
    expect(quarantineRecords(src, "a.test.ts", TODAY)).toEqual([
      {
        file: "a.test.ts",
        line: 2,
        issue: "#101",
        since: "2026-12-01",
        until: "2026-12-08",
        title: "flaky one",
        fullName: "flaky one",
        suites: [],
      },
      {
        file: "a.test.ts",
        line: 3,
        issue: "#102",
        since: "2026-12-02",
        until: "2026-12-09",
        title: "flaky two",
        fullName: "flaky two",
        suites: [],
      },
      {
        file: "a.test.ts",
        line: 7,
        issue: "#104",
        since: "2026-12-01",
        until: "2026-12-08",
      },
    ]);
  });
});
