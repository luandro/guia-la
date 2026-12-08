import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { seedAB } from "../packages/db/src/ab-fixture.test-helper.ts";
import { createRepositoryContext } from "../packages/db/src/index.ts";
import { applyMigrations } from "../packages/db/src/migrate.ts";
import { createTestD1 } from "../packages/testing/src/d1.ts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { exportD1 } from "./export-d1.mjs";
import { dataTables, DumpError } from "./lib/d1-dump.mjs";
import { runDrill } from "./restore-drill.mjs";
import type { DrillOptions } from "./restore-drill.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const hook = join(here, "..", "tools", "d1-parity", "ts-resolve.mjs");
const drillCli = join(here, "restore-drill.mjs");
const exportCli = join(here, "export-d1.mjs");

const NOW = new Date("2026-12-06T12:00:00Z");
const fixedNow = () => NOW;

let dir: string;
let src: string;
let exportSerial = 0;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "backup-restore-"));
  src = join(dir, "src.sqlite");
  const d1 = createTestD1({ filename: src });
  await applyMigrations(d1);
  await seedAB(d1);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const sha256File = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");

const exportSrc = () => {
  // A fresh out dir per call: exportD1 refuses to overwrite, and the clock is
  // fixed, so two exports in one test would otherwise collide on the name.
  const result = exportD1({
    db: src,
    outDir: join(dir, "out-" + exportSerial++),
    now: fixedNow,
  });
  // An export that produced no files must fail as an assertion, not as an
  // ENOENT deep inside a later read.
  expect(existsSync(result.dumpPath)).toBe(true);
  expect(existsSync(result.manifestPath)).toBe(true);
  return result;
};

const rawSrc = () => new DatabaseSync(src);

const editDump = (dumpPath: string, change: (text: string) => string) => {
  const text = readFileSync(dumpPath, "utf8");
  const next = change(text);
  expect(next).not.toBe(text);
  writeFileSync(dumpPath, next);
};

const cleanDrill = (opts: Partial<DrillOptions> = {}) =>
  runDrill({ dump: exportSrc().dumpPath, target: "scratch", ...opts });

const scratchDirs = () =>
  new Set(readdirSync(tmpdir()).filter((n) => n.startsWith("restore-drill-")));

const runCli = (args: string[]) =>
  spawnSync(process.execPath, ["--import", hook, ...args], {
    encoding: "utf8",
  });

describe("export-d1", () => {
  it("refuses a source containing a virtual table", () => {
    const raw = rawSrc();
    raw.exec("CREATE VIRTUAL TABLE v USING fts5(x)");
    raw.close();

    let error: unknown;
    try {
      exportD1({ db: src, outDir: join(dir, "out"), now: fixedNow });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(DumpError);
    expect((error as DumpError).code).toBe("virtual_table");

    const cli = runCli([exportCli, "--db", src, "--out", join(dir, "out-cli")]);
    expect(cli.status).toBe(2);
    expect(cli.stderr).toMatch(/virtual table/);
  });

  it("never writes the source", () => {
    expect(existsSync(src)).toBe(true);
    const before = sha256File(src);
    const result = exportD1({
      db: src,
      outDir: join(dir, "out"),
      now: fixedNow,
    });
    expect(existsSync(result.dumpPath)).toBe(true);
    expect(sha256File(src)).toBe(before);
  });

  it("clean dump: manifest lists every table with counts and checksums", () => {
    const { manifest } = exportSrc();
    const raw = rawSrc();
    const names = dataTables(raw);
    raw.close();

    expect(Object.keys(manifest.tables).sort()).toEqual([...names].sort());
    expect(names).toContain("tide_observations");
    expect(names).toContain("tide_fetch_status");
    expect(names).toContain("places");
    expect(names).toContain("destinations");
    expect(names).toContain("migrations_log");
    expect(names).toContain("sqlite_sequence");
    expect(manifest.tables.places?.rows).toBeGreaterThanOrEqual(2);
    expect(manifest.tables.tide_observations?.rows).toBeGreaterThanOrEqual(2);
    for (const digest of Object.values(manifest.tables)) {
      expect(digest.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});

describe("restore drill", () => {
  it("clean drill passes: counts and checksums match", async () => {
    const report = await cleanDrill();
    expect(report.ok).toBe(true);
    expect(report.exitCode).toBe(0);
    expect(report.failures).toEqual([]);
    expect(Object.keys(report.tables).length).toBeGreaterThanOrEqual(13);
    for (const [table, pair] of Object.entries(report.tables)) {
      expect(pair.actual, table).toEqual(pair.expected);
    }
  });

  it("reopens scratch and runs integrity_check and foreign_key_check", async () => {
    const clean = await cleanDrill();
    expect(clean.integrity).toEqual(["ok"]);
    expect(clean.foreignKeyViolations).toEqual([]);

    const corrupt = await runDrill({
      dump: exportSrc().dumpPath,
      target: "scratch",
      afterRestore: (scratch) => {
        const fd = openSync(scratch, "r+");
        try {
          writeSync(fd, Buffer.alloc(512, 0xff), 0, 512, 2 * 4096);
        } finally {
          closeSync(fd);
        }
      },
    });
    expect(corrupt.ok).toBe(false);
    expect(corrupt.failures.some((f) => f.check === "integrity_check")).toBe(
      true,
    );
  });

  it("reads restored A and B through the repository with zero cross rows", async () => {
    const report = await cleanDrill();
    expect(report.tenancy.destinations).toEqual(["d-a", "d-b"]);
    expect(report.tenancy.rowsRead).toBeGreaterThanOrEqual(18);
    expect(report.tenancy.crossRows).toBe(0);
    expect(report.failures.some((f) => f.check === "tenancy_missing")).toBe(
      false,
    );
    expect(report.failures.some((f) => f.check === "tenancy_cross")).toBe(
      false,
    );
  });

  it("fails when the repository leaks a tenant", async () => {
    const report = await cleanDrill({
      repositoryFor: (db) => {
        const real = createRepositoryContext({ DB: db as never });
        return {
          resolveDestination: (slug) => real.resolveDestination(slug),
          resolveEditorRole: (email) => real.resolveEditorRole(email),
          resolveEditorRoleFor: (email, slug) =>
            real.resolveEditorRoleFor(email, slug),
          forDestination: (id) => {
            const repo = real.forDestination(id);
            return {
              ...repo,
              places: {
                ...repo.places,
                list: async (options?: { limit?: number; offset?: number }) => {
                  const b = await real.resolveDestination("serra");
                  return real.forDestination(b as never).places.list(options);
                },
              },
            };
          },
        };
      },
    });
    expect(report.exitCode).toBe(1);
    expect(report.tenancy.crossRows).toBeGreaterThan(0);
    expect(report.failures).toContainEqual(
      expect.objectContaining({ check: "tenancy_cross", table: "places" }),
    );
  });

  it("fails when a restored tenant row is missing (an empty read must not pass)", async () => {
    const report = await cleanDrill({
      repositoryFor: (db) => {
        const real = createRepositoryContext({ DB: db as never });
        return {
          resolveDestination: (slug) => real.resolveDestination(slug),
          resolveEditorRole: (email) => real.resolveEditorRole(email),
          resolveEditorRoleFor: (email, slug) =>
            real.resolveEditorRoleFor(email, slug),
          forDestination: (id) => {
            const repo = real.forDestination(id);
            return {
              ...repo,
              places: { ...repo.places, list: async () => [] },
            };
          },
        };
      },
    });
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual(
      expect.objectContaining({ check: "tenancy_missing", table: "places" }),
    );
  });

  it("altered row with the same count exits non-zero naming the table", async () => {
    const { dumpPath } = exportSrc();
    editDump(dumpPath, (text) =>
      text
        .split("\n")
        .map((line) =>
          line.startsWith('INSERT INTO "places"') && line.includes("'p-b'")
            ? line.replace("seed-b", "seed-x")
            : line,
        )
        .join("\n"),
    );

    const report = await runDrill({ dump: dumpPath, target: "scratch" });
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual(
      expect.objectContaining({ check: "checksum", table: "places" }),
    );
    expect(
      report.failures.some((f) => f.check === "rows" && f.table === "places"),
    ).toBe(false);
  });

  it("deleted row exits non-zero naming the table", async () => {
    const { dumpPath } = exportSrc();
    editDump(dumpPath, (text) => {
      const lines = text.split("\n");
      const at = lines.findIndex((l) =>
        l.startsWith('INSERT INTO "tide_observations"'),
      );
      expect(at).toBeGreaterThanOrEqual(0);
      lines.splice(at, 1);
      return lines.join("\n");
    });

    const report = await runDrill({ dump: dumpPath, target: "scratch" });
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual(
      expect.objectContaining({ check: "rows", table: "tide_observations" }),
    );
  });

  it("dangling foreign key is caught by foreign_key_check", async () => {
    const { dumpPath } = exportSrc();
    editDump(dumpPath, (text) =>
      text
        .split("\n")
        .map((line) =>
          line.startsWith('INSERT INTO "media"')
            ? line.replace(/'p-[ab]'/, "'p-zzz'")
            : line,
        )
        .join("\n"),
    );

    const report = await runDrill({ dump: dumpPath, target: "scratch" });
    expect(report.exitCode).toBe(1);
    expect(report.foreignKeyViolations).toContainEqual(
      expect.objectContaining({ table: "media" }),
    );
  });

  it("schema drift is caught", async () => {
    const { dumpPath } = exportSrc();
    editDump(dumpPath, (text) =>
      text.replace(/^\tCONSTRAINT "places_lat_lng" CHECK\(.*\),?$\n/m, ""),
    );

    const report = await runDrill({ dump: dumpPath, target: "scratch" });
    expect(report.exitCode).toBe(1);
    const failure = report.failures.find((f) => f.check === "schema");
    expect(failure?.detail).toContain("table:places");
  });

  it("scratch is removed unless --keep", async () => {
    const dump = exportSrc().dumpPath;
    const before = scratchDirs();

    const removed = await runDrill({ dump, target: "scratch" });
    expect(removed.ok).toBe(true);
    expect([...scratchDirs()].filter((n) => !before.has(n))).toEqual([]);

    const kept = await runDrill({ dump, target: "scratch", keep: true });
    expect(kept.ok).toBe(true);
    const added = [...scratchDirs()].filter((n) => !before.has(n));
    expect(added).toHaveLength(1);
    rmSync(join(tmpdir(), added[0] as string), {
      recursive: true,
      force: true,
    });
  });
});

describe("restore drill CLI", () => {
  it("altered dump exits 1 and stderr names the table", () => {
    const { dumpPath } = exportSrc();
    editDump(dumpPath, (text) =>
      text
        .split("\n")
        .map((line) =>
          line.startsWith('INSERT INTO "places"') && line.includes("'p-b'")
            ? line.replace("seed-b", "seed-x")
            : line,
        )
        .join("\n"),
    );

    const r = runCli([drillCli, "--target", "scratch", "--dump", dumpPath]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/FAIL checksum places/);
  });

  it("target other than scratch exits 2 with no scratch file; a missing dump exits 2", () => {
    const dump = exportSrc().dumpPath;
    const before = scratchDirs();

    const remote = runCli([drillCli, "--target", "remote", "--dump", dump]);
    expect(remote.status).toBe(2);
    expect(remote.stderr).toContain("only --target scratch");
    expect([...scratchDirs()].filter((n) => !before.has(n))).toEqual([]);

    const missing = runCli([
      drillCli,
      "--target",
      "scratch",
      "--dump",
      join(dir, "nope.sql"),
    ]);
    expect(missing.status).toBe(2);

    const badManifest = join(dir, "bad.manifest.json");
    writeFileSync(badManifest, JSON.stringify({ format: 2, tables: {} }));
    const invalid = runCli([
      drillCli,
      "--target",
      "scratch",
      "--dump",
      dump,
      "--manifest",
      badManifest,
    ]);
    expect(invalid.status).toBe(2);
  });
});
