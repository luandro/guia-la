import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { findPragmaRebuilds, findVirtualTables } from "./migration-guard.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const lines = (sql: string) => findVirtualTables(sql).map((f) => f.line);

describe("findVirtualTables", () => {
  it("finds the plain statement and reports its line", () => {
    expect(
      lines("CREATE TABLE a (x);\nCREATE VIRTUAL TABLE t USING fts5(x);"),
    ).toEqual([2]);
  });
  it.each([
    ["lower case", "create virtual table t using fts5(x);"],
    ["mixed case", "CrEaTe ViRtUaL tAbLe t USING fts5(x);"],
    ["extra spaces and tabs", "CREATE   \t VIRTUAL  TABLE t USING fts5(x);"],
    ["split over lines", "CREATE\n  VIRTUAL\n  TABLE t USING fts5(x);"],
    [
      "after a block comment",
      "/* fts */ CREATE VIRTUAL TABLE t USING fts5(x);",
    ],
    [
      "after a line comment",
      "-- search\nCREATE VIRTUAL TABLE t USING fts5(x);",
    ],
    [
      "comment between the words",
      "CREATE /* x */ VIRTUAL/**/TABLE t USING fts5(x);",
    ],
    ["IF NOT EXISTS", "CREATE VIRTUAL TABLE IF NOT EXISTS t USING fts5(x);"],
    [
      "inside a multi-line statement block",
      "--> statement-breakpoint\nCREATE TABLE a (x);\n--> statement-breakpoint\nCREATE\nVIRTUAL TABLE t USING fts5(x);",
    ],
  ])("finds it: %s", (_name, sql) => {
    expect(findVirtualTables(sql)).toHaveLength(1);
  });
  it("reports the line of CREATE when the words span lines", () => {
    expect(
      lines("SELECT 1;\n\nCREATE\nVIRTUAL TABLE t USING fts5(x);"),
    ).toEqual([3]);
  });
  it.each([
    [
      "mentioned in a line comment",
      "-- CREATE VIRTUAL TABLE t\nCREATE TABLE a (x);",
    ],
    [
      "mentioned in a block comment",
      "/* CREATE VIRTUAL TABLE t */ CREATE TABLE a (x);",
    ],
    [
      "inside a string literal",
      "INSERT INTO a VALUES ('CREATE VIRTUAL TABLE');",
    ],
    ["a column named virtual", "CREATE TABLE a (virtual TEXT);"],
  ])("ignores it: %s", (_name, sql) => {
    expect(findVirtualTables(sql)).toEqual([]);
  });
});

describe("identifier quoting", () => {
  it.each([
    [
      "bracket identifier holding --",
      "SELECT [a--b]; CREATE VIRTUAL TABLE t USING fts5(x);",
    ],
    [
      "backtick identifier holding --",
      "SELECT \`a--b\`; CREATE VIRTUAL TABLE t USING fts5(x);",
    ],
    [
      "bracket identifier holding /*",
      "SELECT [a/*b]; CREATE VIRTUAL TABLE t USING fts5(x);",
    ],
  ])("still finds it after: %s", (_n, sql) => {
    expect(findVirtualTables(sql)).toHaveLength(1);
  });
  it("ignores the words inside a bracket identifier", () => {
    expect(findVirtualTables("SELECT [CREATE VIRTUAL TABLE] FROM a;")).toEqual(
      [],
    );
  });
});

describe("PRAGMA with a table rebuild", () => {
  const rebuild =
    "PRAGMA foreign_keys=OFF;\n--> statement-breakpoint\nCREATE TABLE \`__new_a\` (x);\n";
  it("flags PRAGMA plus __new_, naming the PRAGMA line", () => {
    expect(findPragmaRebuilds(rebuild).map((f) => f.line)).toEqual([1]);
  });
  it("allows PRAGMA alone, __new_ alone, and mentions in comments", () => {
    expect(findPragmaRebuilds("PRAGMA foreign_keys=ON;")).toEqual([]);
    expect(findPragmaRebuilds("CREATE TABLE \`__new_a\` (x);")).toEqual([]);
    expect(
      findPragmaRebuilds("-- PRAGMA x\nCREATE TABLE \`__new_a\` (x);"),
    ).toEqual([]);
  });
});

describe("committed migrations", () => {
  it("pass the guard (so pnpm test holds the spec line)", () => {
    const r = spawnSync(
      "node",
      [
        join(here, "migration-guard.mjs"),
        join(here, "../../packages/db/drizzle"),
      ],
      { encoding: "utf8" },
    );
    expect(r.status, r.stderr).toBe(0);
  });
  it("the CLI fails a PRAGMA plus rebuild migration naming file and line", () => {
    const d = mkdtempSync(join(tmpdir(), "mig-guard-"));
    writeFileSync(
      join(d, "0002_x.sql"),
      "PRAGMA foreign_keys=OFF;\nCREATE TABLE \`__new_a\` (x);",
    );
    const r = spawnSync("node", [join(here, "migration-guard.mjs"), d], {
      encoding: "utf8",
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("0002_x.sql:1");
  });
});

describe("CLI", () => {
  const cli = join(here, "migration-guard.mjs");
  function dir(files: Record<string, string>) {
    const d = mkdtempSync(join(tmpdir(), "mig-guard-"));
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(d, name)), { recursive: true });
      writeFileSync(join(d, name), text);
    }
    return d;
  }
  const run = (d: string) => spawnSync("node", [cli, d], { encoding: "utf8" });

  it("exits 1 naming file and line", () => {
    const d = dir({
      "0001_a.sql":
        "CREATE TABLE a (x);\n  create virtual table t using fts5(x);",
    });
    const r = run(d);
    expect(r.status).toBe(1);
    expect(r.stderr + r.stdout).toContain("0001_a.sql:2");
  });
  it("scans subdirectories and exits 0 on clean SQL", () => {
    expect(run(dir({ "a/0001.sql": "CREATE TABLE a (x);" })).status).toBe(0);
    expect(
      run(dir({ "a/0001.sql": "CREATE VIRTUAL TABLE t USING fts5(x);" }))
        .status,
    ).toBe(1);
  });
  it("fails when the directory is missing", () => {
    expect(run(join(tmpdir(), "no-such-dir-xyz")).status).toBe(1);
  });
});
