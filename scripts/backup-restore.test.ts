import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { abIds, seedAB } from "../packages/db/src/ab-fixture.test-helper.ts";
import { createRepositoryContext } from "../packages/db/src/index.ts";
import type {
  Repository,
  RepositoryContext,
} from "../packages/db/src/index.ts";
import { applyMigrations } from "../packages/db/src/migrate.ts";
import { seedRows } from "../packages/db/src/test-support.ts";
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

const fixedClock = join(here, "test-support", "fixed-clock.mjs");

const runCli = (
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
  preloads: string[] = [],
) =>
  spawnSync(
    process.execPath,
    [
      ...preloads.flatMap((preload) => ["--import", preload]),
      "--import",
      hook,
      ...args,
    ],
    { encoding: "utf8", env },
  );

/** Every .sql under dir, at any depth (the backup is one directory). */
const findSql = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return findSql(path);
    return entry.name.endsWith(".sql") ? [path] : [];
  });

/** The A/B seed's shared keys and the row each tenant owns. */
const abFixture = () => ({
  placeSlug: "praia",
  tideStation: "st",
  source: "prov",
  destinations: Object.fromEntries(
    (["a", "b"] as const).map((tag) => [
      "d-" + tag,
      {
        placeId: abIds(tag).place,
        tideId: abIds(tag).tide,
        failureReason: "seed-" + tag,
      },
    ]),
  ),
});

type WrapRepository = (
  repo: Repository,
  real: RepositoryContext,
) => Partial<Repository>;

const repositoryWith =
  (wrap: WrapRepository) =>
  (db: unknown): RepositoryContext => {
    const real = createRepositoryContext({ DB: db as never });
    return {
      ...real,
      forDestination: (id) => {
        const repo = real.forDestination(id);
        return { ...repo, ...wrap(repo, real) };
      },
    };
  };

const drillAB = (wrap?: WrapRepository) =>
  cleanDrill({
    fixture: abFixture(),
    ...(wrap ? { repositoryFor: repositoryWith(wrap) } : {}),
  } as Partial<DrillOptions>);

const fileMode = (path: string) => statSync(path).mode & 0o777;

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

  it("refuses embedded NUL text from SQL, names the table and publishes nothing", () => {
    const raw = rawSrc();
    raw.exec("CREATE TABLE nul_probe (x TEXT)");
    raw.exec("INSERT INTO nul_probe (x) VALUES ('a' || char(0) || 'b')");
    raw.close();

    const outDir = join(dir, "out-nul");
    let error: unknown;
    try {
      exportD1({ db: src, outDir, now: fixedNow });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(DumpError);
    expect((error as DumpError).code).toBe("nul_in_text");
    expect((error as DumpError).table).toBe("nul_probe");
    expect(readdirSync(outDir)).toEqual([]);

    const cli = runCli([exportCli, "--db", src, "--out", outDir]);
    expect(cli.status).toBe(2);
    expect(cli.stderr).toMatch(/nul_probe/);
    expect(readdirSync(outDir)).toEqual([]);
  });

  it("publishes one directory and refuses a second export with the same stamp", () => {
    const outDir = join(dir, "out-atomic");
    const first = exportD1({ db: src, outDir, now: fixedNow });
    const dump = readFileSync(first.dumpPath, "utf8");
    const manifest = readFileSync(first.manifestPath, "utf8");

    expect(() => exportD1({ db: src, outDir, now: fixedNow })).toThrow(
      /refusing to overwrite/,
    );

    expect(readFileSync(first.dumpPath, "utf8")).toBe(dump);
    expect(readFileSync(first.manifestPath, "utf8")).toBe(manifest);
    expect(readdirSync(outDir)).toEqual([basename(dirname(first.dumpPath))]);

    const outCli = join(dir, "out-atomic-cli");
    const args = [exportCli, "--db", src, "--out", outCli];
    // A fixed stamp through the CLI: two runs in different wall-clock seconds
    // would get different names and the second would not collide. The clock is
    // pinned by a test-only preload, not by the production CLI.
    const env = { ...process.env, FIXED_CLOCK_NOW: NOW.toISOString() };
    expect(runCli(args, env, [fixedClock]).status).toBe(0);
    expect(readdirSync(outCli)).toEqual(["backup-20261206T120000Z"]);
    const entries = readdirSync(outCli);
    const second = runCli(args, env, [fixedClock]);
    expect(second.status).toBe(2);
    expect(second.stderr).toMatch(/refusing to overwrite/);
    expect(readdirSync(outCli)).toEqual(entries);
  });

  it("ignores EXPORT_D1_NOW: the CLI stamp is the real clock", () => {
    const outDir = join(dir, "out-env-clock");
    // An instant no wall clock can produce: if the CLI read the env var, the
    // directory name and createdAt would both be this one.
    const envStamp = "2000-01-01T00:00:00Z";
    const before = Date.now();
    const cli = runCli([exportCli, "--db", src, "--out", outDir], {
      ...process.env,
      EXPORT_D1_NOW: envStamp,
    });
    const after = Date.now();
    expect(cli.status, cli.stderr).toBe(0);

    const [base = ""] = readdirSync(outDir);
    expect(base).not.toBe("backup-20000101T000000Z");
    const manifest = JSON.parse(
      readFileSync(join(outDir, base, base + ".manifest.json"), "utf8"),
    );
    const createdAt = Date.parse(manifest.createdAt);
    expect(createdAt).toBeGreaterThanOrEqual(Math.floor(before / 1000) * 1000);
    expect(createdAt).toBeLessThanOrEqual(after);
  });

  it("a rename-time collision keeps the existing directory and removes the temp", () => {
    const learn = exportD1({
      db: src,
      outDir: join(dir, "out-learn-rename"),
      now: fixedNow,
    });
    const base = basename(dirname(learn.dumpPath));
    const outDir = join(dir, "out-rename-fail");
    mkdirSync(outDir, { recursive: true });
    const finalDir = join(outDir, base);

    expect(() =>
      exportD1({
        db: src,
        outDir,
        now: fixedNow,
        // Runs after the existsSync pre-check: creating the final directory
        // here forces the rename itself to fail, not the earlier check.
        beforePublish: () => {
          mkdirSync(finalDir);
          writeFileSync(join(finalDir, "sentinel"), "keep");
        },
      }),
    ).toThrow(/refusing to overwrite/);

    expect(readdirSync(finalDir)).toEqual(["sentinel"]);
    expect(readdirSync(outDir).filter((name) => name.endsWith(".tmp"))).toEqual(
      [],
    );
    expect(readdirSync(outDir)).toEqual([base]);
  });

  it("a failed publication leaves no partial final artifacts", () => {
    const learn = exportD1({
      db: src,
      outDir: join(dir, "out-learn"),
      now: fixedNow,
    });
    const base = basename(dirname(learn.dumpPath));
    const outDir = join(dir, "out-fail");
    const finalDir = join(outDir, base);
    mkdirSync(finalDir, { recursive: true });
    writeFileSync(join(finalDir, "sentinel"), "keep");

    expect(() => exportD1({ db: src, outDir, now: fixedNow })).toThrow(
      /refusing to overwrite/,
    );

    expect(readdirSync(finalDir)).toEqual(["sentinel"]);
    expect(readdirSync(outDir)).toEqual([base]);
  });

  it("writes the backup directory 0700 and both files 0600", () => {
    const { dumpPath, manifestPath } = exportD1({
      db: src,
      outDir: join(dir, "out-mode"),
      now: fixedNow,
    });
    expect(fileMode(dirname(dumpPath))).toBe(0o700);
    expect(fileMode(dumpPath)).toBe(0o600);
    expect(fileMode(manifestPath)).toBe(0o600);
  });

  it("keeps a table named __proto__ and catches a same-count content change", async () => {
    const raw = rawSrc();
    raw.exec('CREATE TABLE "__proto__" (x TEXT)');
    raw.exec(`INSERT INTO "__proto__" (x) VALUES ('a')`);
    raw.close();

    const { dumpPath, manifest } = exportSrc();
    expect(Object.keys(manifest.tables)).toContain("__proto__");

    editDump(dumpPath, (text) =>
      text.replace(
        `INSERT INTO "__proto__" ("x") VALUES('a');`,
        `INSERT INTO "__proto__" ("x") VALUES('b');`,
      ),
    );
    const report = await runDrill({ dump: dumpPath, target: "scratch" });
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual(
      expect.objectContaining({ check: "checksum", table: "__proto__" }),
    );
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

  it("restores a tenant with more than 50 places", async () => {
    const d1 = createTestD1({
      filename: src,
      maxQueriesPerInvocation: 10_000,
    });
    const context = createRepositoryContext({ DB: d1 as never });
    const a = await context.resolveDestination("cotijuba");
    expect(a).not.toBeNull();
    await seedRows(
      d1,
      a as never,
      "places",
      Array.from({ length: 51 }, (_, i) => ({
        id: "p-extra-" + i,
        slug: "extra-" + i,
        categoryId: "beach-a",
        lat: 0,
        lng: 0,
        content: {
          en: { name: "extra", summary: "s", machineTranslated: false },
        },
        source: "seed-a",
        sourceUrl: "https://example.invalid/s",
        checkedAt: new Date(NOW),
        license: "CC-BY-4.0",
        status: "published" as const,
      })),
    );

    const report = await cleanDrill();
    expect(report.failures).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.tenancy.rowsRead).toBeGreaterThan(50);
  });

  it("fails when a scoped table is neither probed nor checksum-only", async () => {
    const report = await cleanDrill({
      afterRestore: (scratch) => {
        const db = new DatabaseSync(scratch);
        try {
          db.exec(
            'CREATE TABLE "events" (id TEXT PRIMARY KEY, destination_id TEXT NOT NULL)',
          );
        } finally {
          db.close();
        }
      },
    });
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual(
      expect.objectContaining({
        check: "tenancy_missing",
        table: "events",
      }),
    );
  });

  it("an extra restored table exits 1 naming it", async () => {
    const report = await cleanDrill({
      afterRestore: (scratch) => {
        const db = new DatabaseSync(scratch);
        try {
          db.exec('CREATE TABLE "stray" (x TEXT)');
        } finally {
          db.close();
        }
      },
    });
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual(
      expect.objectContaining({ check: "extra_table", table: "stray" }),
    );
  });

  it("row text that looks like a virtual table round-trips", async () => {
    const raw = rawSrc();
    // A literal newline before CREATE VIRTUAL TABLE: a line-based scan of the
    // dump would read this row value as a statement, a literal-aware one does
    // not. (A JSON column escapes the newline, which hides it from a line scan.)
    raw.exec(
      `UPDATE media SET attribution = 'first line' || char(10) || 'CREATE VIRTUAL TABLE v USING fts5(x)'`,
    );
    raw.close();

    const report = await cleanDrill();
    expect(report.failures).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it("refuses a virtual table in the dump before loading it", async () => {
    const { dumpPath } = exportSrc();
    appendFileSync(dumpPath, "\nCREATE VIRTUAL TABLE v USING fts5(x);\n");
    let restored = false;

    const report = await runDrill({
      dump: dumpPath,
      target: "scratch",
      afterRestore: () => {
        restored = true;
      },
    });
    expect(report.exitCode).toBe(2);
    expect(restored).toBe(false);
    expect(report.failures).toContainEqual(
      expect.objectContaining({ check: "input" }),
    );
    expect(report.failures.map((f) => f.detail).join("\n")).toMatch(
      /virtual table/,
    );
  });

  it("refuses a virtual table whose module is not compiled in as an input error", async () => {
    const { dumpPath } = exportSrc();
    appendFileSync(
      dumpPath,
      "\nCREATE VIRTUAL TABLE v USING no_such_module(x);\n",
    );
    let restored = false;

    const report = await runDrill({
      dump: dumpPath,
      target: "scratch",
      afterRestore: () => {
        restored = true;
      },
    });
    expect(report.exitCode).toBe(2);
    expect(restored).toBe(false);
    expect(report.failures).toContainEqual(
      expect.objectContaining({ check: "input" }),
    );
    expect(report.failures.some((f) => f.check === "restore")).toBe(false);
  });

  it("fails when a scoped table declares Destination_ID", async () => {
    const report = await cleanDrill({
      afterRestore: (scratch) => {
        const db = new DatabaseSync(scratch);
        try {
          db.exec(
            'CREATE TABLE "Events" (id TEXT PRIMARY KEY, Destination_ID TEXT NOT NULL)',
          );
        } finally {
          db.close();
        }
      },
    });
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual(
      expect.objectContaining({
        check: "tenancy_missing",
        table: "Events",
      }),
    );
  });

  it("fails when destination_id is a generated column", async () => {
    const report = await cleanDrill({
      afterRestore: (scratch) => {
        const db = new DatabaseSync(scratch);
        try {
          db.exec(
            'CREATE TABLE "generated_scope" (scope TEXT NOT NULL, destination_id TEXT GENERATED ALWAYS AS (scope) VIRTUAL)',
          );
        } finally {
          db.close();
        }
      },
    });
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual(
      expect.objectContaining({
        check: "tenancy_missing",
        table: "generated_scope",
      }),
    );
  });

  it("preserves the sign of a negative zero REAL", async () => {
    const raw = rawSrc();
    // No affinity: REAL affinity normalizes -0.0 to +0 at storage time, so an
    // untyped column is where a REAL negative zero actually survives.
    raw.exec("CREATE TABLE neg_zero (x)");
    raw.exec("INSERT INTO neg_zero (x) VALUES (-0.0)");
    raw.close();

    const { dumpPath } = exportSrc();
    expect(readFileSync(dumpPath, "utf8")).toContain("VALUES(-0.0)");
    const report = await runDrill({
      dump: dumpPath,
      target: "scratch",
      afterRestore: (scratch) => {
        const db = new DatabaseSync(scratch);
        try {
          const row = db.prepare("SELECT x FROM neg_zero").get() as {
            x: number;
          };
          expect(Object.is(row.x, -0)).toBe(true);
        } finally {
          db.close();
        }
      },
    });
    expect(report.ok).toBe(true);
  });
});

describe("restore drill A/B fixture expectations", () => {
  it("passes on a clean A/B restore", async () => {
    const report = await drillAB();
    expect(report.failures).toEqual([]);
    expect(report.ok).toBe(true);
  });

  it("fails when byId returns another tenant's place", async () => {
    const report = await drillAB((repo, real) => ({
      places: {
        ...repo.places,
        byId: async () => {
          const other = await real.resolveDestination("serra");
          return real.forDestination(other as never).places.bySlug("praia");
        },
      },
    }));
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual({
      check: "tenancy_cross",
      table: "places",
      detail: "fixture byId(p-b) returned d-b",
    });
  });

  it("fails when bySlug returns null", async () => {
    const report = await drillAB((repo) => ({
      places: { ...repo.places, bySlug: async () => null },
    }));
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual({
      check: "tenancy_missing",
      table: "places",
      detail: "fixture place slug praia did not resolve",
    });
  });

  it("fails when latest returns another row of the right destination", async () => {
    const report = await drillAB((repo) => ({
      tideObservations: {
        ...repo.tideObservations,
        latest: async (station) => {
          const row = await repo.tideObservations.latest(station);
          return row ? { ...row, id: "t-other" } : row;
        },
      },
    }));
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual({
      check: "tenancy_missing",
      table: "tide_observations",
      detail: "fixture tide station st resolved to t-other, not t-a",
    });
  });

  it("fails when bySource returns the wrong failure reason", async () => {
    const report = await drillAB((repo) => ({
      tideFetchStatus: {
        ...repo.tideFetchStatus,
        bySource: async (source) => {
          const row = await repo.tideFetchStatus.bySource(source);
          return row ? { ...row, failureReason: "wrong" } : row;
        },
      },
    }));
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual({
      check: "tenancy_missing",
      table: "tide_fetch_status",
      detail: "fixture source prov failure reason is wrong, not seed-a",
    });
  });

  it("fails when an expected row is gone from the restored database", async () => {
    const report = await runDrill({
      dump: exportSrc().dumpPath,
      target: "scratch",
      fixture: abFixture(),
      afterRestore: (scratch) => {
        const db = new DatabaseSync(scratch);
        try {
          db.exec("DELETE FROM tide_observations WHERE id = 't-b'");
        } finally {
          db.close();
        }
      },
    } as DrillOptions);
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual(
      expect.objectContaining({
        check: "tenancy_missing",
        table: "tide_observations",
      }),
    );
  });
});

describe("restore drill default-path shared-key checks", () => {
  const drillShared = (wrap: WrapRepository) =>
    cleanDrill({ repositoryFor: repositoryWith(wrap) });

  it("fails when byId returns another tenant's place", async () => {
    const report = await drillShared((repo, real) => ({
      places: {
        ...repo.places,
        byId: async () => {
          const other = await real.resolveDestination("serra");
          return real.forDestination(other as never).places.bySlug("praia");
        },
      },
    }));
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual({
      check: "tenancy_cross",
      table: "places",
      detail: "byId(p-b) returned a row of another tenant",
    });
  });

  it("fails when bySlug returns null", async () => {
    const report = await drillShared((repo) => ({
      places: { ...repo.places, bySlug: async () => null },
    }));
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual({
      check: "tenancy_missing",
      table: "places",
      detail: "shared place slug praia did not resolve",
    });
  });

  it("fails when bySlug returns another place of the same tenant", async () => {
    const report = await drillShared((repo) => ({
      places: {
        ...repo.places,
        bySlug: async (slug) => {
          const row = await repo.places.bySlug(slug);
          return row ? { ...row, id: "p-other" } : row;
        },
      },
    }));
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual({
      check: "tenancy_missing",
      table: "places",
      detail: "shared place slug praia resolved to p-other, not p-a",
    });
  });

  it("fails when latest returns another row of the right destination", async () => {
    const report = await drillShared((repo) => ({
      tideObservations: {
        ...repo.tideObservations,
        latest: async (station) => {
          const row = await repo.tideObservations.latest(station);
          return row ? { ...row, id: "t-other" } : row;
        },
      },
    }));
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual({
      check: "tenancy_missing",
      table: "tide_observations",
      detail: "shared tide station st resolved to t-other, not t-a",
    });
  });

  it("fails when bySource returns the wrong failure reason", async () => {
    const report = await drillShared((repo) => ({
      tideFetchStatus: {
        ...repo.tideFetchStatus,
        bySource: async (source) => {
          const row = await repo.tideFetchStatus.bySource(source);
          return row ? { ...row, failureReason: "wrong" } : row;
        },
      },
    }));
    expect(report.exitCode).toBe(1);
    expect(report.failures).toContainEqual({
      check: "tenancy_missing",
      table: "tide_fetch_status",
      detail: "shared source prov failure reason is wrong, not seed-a",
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

  it("--backup accepts the published backup directory", () => {
    const { dumpPath } = exportSrc();
    const r = runCli([
      drillCli,
      "--target",
      "scratch",
      "--backup",
      dirname(dumpPath),
    ]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("restore-drill: OK");
  });

  it("the documented root commands run without a -- separator", () => {
    const outDir = join(dir, "cli-root-export");
    const exported = spawnSync(
      "pnpm",
      ["backup:export", "--db", src, "--out", outDir],
      { encoding: "utf8" },
    );
    expect(exported.status, exported.stderr).toBe(0);
    const dumps = findSql(outDir);
    expect(dumps).toHaveLength(1);

    const drilled = spawnSync(
      "pnpm",
      ["backup:drill", "--dump", dumps[0] as string],
      { encoding: "utf8" },
    );
    expect(drilled.status, drilled.stderr).toBe(0);
    expect(drilled.stdout).toContain("restore-drill: OK");
  });
});
