#!/usr/bin/env node
// Restore drill (07-10): restores a local D1 export into a fresh scratch
// database, checks integrity, foreign keys, per-table content digests and the
// schema, then reads both restored destinations through the repository and
// expects zero cross-tenant rows. `--target scratch` only: a remote restore is
// an owner-run path (docs/runbooks/backup-restore.md).
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { createRepositoryContext } from "../packages/db/src/index.ts";
import { createTestD1 } from "../packages/testing/src/d1.ts";
import { findVirtualTables } from "../tools/migration-guard/migration-guard.mjs";

import {
  dataTables,
  sha256,
  tableDigest,
  userObjects,
} from "./lib/d1-dump.mjs";

const HEX64 = /^[0-9a-f]{64}$/;
const messageOf = (error) =>
  error instanceof Error ? error.message : String(error);

function defaultManifest(dump) {
  return dump.endsWith(".sql")
    ? dump.slice(0, -4) + ".manifest.json"
    : dump + ".manifest.json";
}

/** Hand-written validation: zod is not a root dependency. */
function manifestProblem(manifest) {
  if (!manifest || typeof manifest !== "object") return "not an object";
  if (manifest.format !== 1) return "format must be 1";
  if (!manifest.tables || typeof manifest.tables !== "object") {
    return "tables missing";
  }
  for (const [name, digest] of Object.entries(manifest.tables)) {
    if (!digest || typeof digest !== "object") {
      return "tables." + name + " is not an object";
    }
    if (!Number.isSafeInteger(digest.rows) || digest.rows < 0) {
      return "tables." + name + ".rows is not a row count";
    }
    if (typeof digest.sha256 !== "string" || !HEX64.test(digest.sha256)) {
      return "tables." + name + ".sha256 is not a sha256";
    }
  }
  if (!manifest.schema || typeof manifest.schema !== "object") {
    return "schema missing";
  }
  for (const [name, digest] of Object.entries(manifest.schema)) {
    if (typeof digest !== "string" || !HEX64.test(digest)) {
      return "schema." + name + " is not a sha256";
    }
  }
  return null;
}

const defaultRepository = (db) => createRepositoryContext({ DB: db });

/**
 * @param {{
 *   dump?: string;
 *   backup?: string;
 *   manifest?: string;
 *   target: string;
 *   keep?: boolean;
 *   afterRestore?: (scratchPath: string) => void;
 *   repositoryFor?: (db: unknown) => unknown;
 *   fixture?: {
 *     placeSlug: string;
 *     tideStation: string;
 *     source: string;
 *     destinations: Record<
 *       string,
 *       { placeId: string; tideId: string; failureReason: string }
 *     >;
 *   };
 * }} opts
 */
export async function runDrill(opts) {
  const failures = [];
  const tables = Object.create(null);
  const integrity = [];
  const foreignKeyViolations = [];
  const tenancy = { destinations: [], rowsRead: 0, crossRows: 0 };
  const add = (check, detail, table) => {
    failures.push(
      table === undefined ? { check, detail } : { check, table, detail },
    );
  };
  const finish = () => ({
    ok: failures.length === 0,
    exitCode:
      failures.length === 0
        ? 0
        : failures.some((f) => f.check === "input")
          ? 2
          : 1,
    tables,
    integrity,
    foreignKeyViolations,
    tenancy,
    failures,
  });

  if (opts.target !== "scratch") {
    add("input", "only --target scratch; remote restore is owner-run");
    return finish();
  }
  let dumpPath = opts.dump;
  if (opts.backup !== undefined) {
    let names = [];
    try {
      names = readdirSync(opts.backup).filter((name) => name.endsWith(".sql"));
    } catch {
      names = [];
    }
    if (names.length !== 1) {
      add("input", "--backup needs exactly one .sql file in " + opts.backup);
      return finish();
    }
    dumpPath = join(opts.backup, names[0]);
  }
  if (!dumpPath) {
    add("input", "--dump or --backup is required");
    return finish();
  }
  if (!existsSync(dumpPath)) {
    add("input", "dump not found: " + dumpPath);
    return finish();
  }
  const manifestPath = opts.manifest ?? defaultManifest(dumpPath);
  if (!existsSync(manifestPath)) {
    add("input", "manifest not found: " + manifestPath);
    return finish();
  }
  const dump = readFileSync(dumpPath, "utf8");
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    add("input", "manifest is not JSON: " + messageOf(error));
    return finish();
  }
  const problem = manifestProblem(manifest);
  if (problem) {
    add("input", "invalid manifest: " + problem);
    return finish();
  }
  // Before any load: a dump that creates a virtual table is an input error
  // (exit 2), whether or not this SQLite build has the module. findVirtualTables
  // blanks comments and literals, so row text cannot be mistaken for a
  // statement and a quoted "CREATE VIRTUAL TABLE" cannot hide one.
  const virtual = findVirtualTables(dump);
  if (virtual.length > 0) {
    add(
      "input",
      "dump contains a virtual table (line " +
        virtual.map((entry) => entry.line).join(",") +
        ")",
    );
    return finish();
  }

  const scratchDir = mkdtempSync(join(tmpdir(), "restore-drill-"));
  const scratch = join(scratchDir, "scratch.sqlite");
  let raw;
  try {
    // Foreign keys off while loading: a dangling row reaches
    // foreign_key_check and is named there, instead of aborting anonymously.
    try {
      const loader = new DatabaseSync(scratch, {
        enableForeignKeyConstraints: false,
      });
      try {
        loader.exec("PRAGMA foreign_keys = OFF");
        loader.exec("BEGIN");
        loader.exec(dump);
        loader.exec("COMMIT");
      } finally {
        loader.close();
      }
    } catch (error) {
      add("restore", messageOf(error));
      return finish();
    }

    opts.afterRestore?.(scratch);

    try {
      raw = new DatabaseSync(scratch, { enableForeignKeyConstraints: true });
      const rows = raw.prepare("PRAGMA integrity_check").all();
      integrity.push(...rows.map((row) => row.integrity_check));
      if (!(integrity.length === 1 && integrity[0] === "ok")) {
        add(
          "integrity_check",
          "integrity_check returned " + integrity.join("; "),
        );
      }
    } catch (error) {
      add("integrity_check", messageOf(error));
    }

    if (raw && integrity.length === 1 && integrity[0] === "ok") {
      try {
        const rows = raw.prepare("PRAGMA foreign_key_check").all();
        for (const row of rows) {
          const rowid =
            row.rowid === undefined || row.rowid === null
              ? null
              : Number(row.rowid);
          foreignKeyViolations.push({
            table: row.table,
            rowid,
            parent: row.parent,
          });
          add(
            "foreign_key_check",
            "dangling row " + rowid + " references " + row.parent,
            row.table,
          );
        }
      } catch (error) {
        add("foreign_key_check", messageOf(error));
      }

      const actualTables = Object.create(null);
      for (const table of dataTables(raw)) {
        actualTables[table] = tableDigest(raw, table);
      }
      for (const [name, expected] of Object.entries(manifest.tables)) {
        const actual = Object.hasOwn(actualTables, name)
          ? actualTables[name]
          : null;
        tables[name] = { expected, actual };
        if (actual === null) {
          add("missing_table", "table missing after restore", name);
        } else if (expected.rows !== actual.rows) {
          add(
            "rows",
            "expected " + expected.rows + " rows, got " + actual.rows,
            name,
          );
        } else if (expected.sha256 !== actual.sha256) {
          add("checksum", "content digest differs", name);
        }
      }
      for (const name of Object.keys(actualTables)) {
        if (!Object.hasOwn(manifest.tables, name)) {
          add("extra_table", "table not in manifest", name);
        }
      }

      const schemaNow = Object.create(null);
      for (const object of userObjects(raw)) {
        schemaNow[object.type + ":" + object.name] = sha256(object.sql);
      }
      for (const name of new Set([
        ...Object.keys(manifest.schema),
        ...Object.keys(schemaNow),
      ])) {
        const owner = name.split(":")[1];
        if (!Object.hasOwn(schemaNow, name)) {
          add("schema", "missing after restore: " + name, owner);
        } else if (!Object.hasOwn(manifest.schema, name)) {
          add("schema", "not in manifest: " + name, owner);
        } else if (manifest.schema[name] !== schemaNow[name]) {
          add("schema", "schema differs for " + name, owner);
        }
      }

      try {
        await probeTenancy(
          raw,
          scratch,
          opts.repositoryFor ?? defaultRepository,
          tenancy,
          add,
          opts.fixture,
        );
      } catch (error) {
        add("tenancy_missing", "probe failed: " + messageOf(error));
      }
    }
    return finish();
  } finally {
    raw?.close();
    if (!opts.keep) rmSync(scratchDir, { recursive: true, force: true });
  }
}

/** key -> destination id -> the raw row, for natural keys shared by tenants. */
function groupBy(rows) {
  const out = new Map();
  for (const row of rows) {
    if (!out.has(row.k)) out.set(row.k, new Map());
    out.get(row.k).set(row.d, row);
  }
  return out;
}

/** Every table read through the repository by the tenancy probe. */
const PROBED_TABLES = new Set([
  "categories",
  "places",
  "media",
  "boat_schedules",
  "local_services",
  "guides",
  "trails",
  "tide_observations",
  "tide_fetch_status",
]);
/** Scoped tables the repository does not expose: the checksum covers them. */
const CHECKSUM_ONLY_TABLES = new Set(["content_audit", "editor_roles"]);

const quoteIdent = (name) => '"' + name.replaceAll('"', '""') + '"';

/**
 * Runs the probe on its own file-backed handle and closes it, so the scratch
 * file is not still open when the drill removes it.
 */
async function probeTenancy(
  raw,
  scratch,
  repositoryFor,
  tenancy,
  add,
  fixture,
) {
  const DB = createTestD1({ filename: scratch });
  try {
    await probeWith(raw, DB, repositoryFor, tenancy, add, fixture);
  } finally {
    DB.close();
  }
}

/**
 * Reads every table the repository exposes for every restored destination and
 * compares it with the raw rows: a cross-tenant row, a missing row or a
 * scoped table with no probe is a failure. Then checks shared natural keys
 * (same slug, station or source in two tenants): each tenant reads its own row,
 * and the other tenant's id is never found. An empty read cannot pass: the
 * expected keys come from the restored database, and the optional fixture
 * expectations come from the seed, not from the restore.
 *
 * The invocation budget is reset before every repository call group (one
 * table page, one media lookup, one shared-key lookup), because the stand-in
 * charges a fixed 50 queries per invocation like D1 Free.
 */
async function probeWith(raw, DB, repositoryFor, tenancy, add, fixture) {
  const context = repositoryFor(DB);
  const destinations = raw
    .prepare("SELECT id, slug FROM destinations ORDER BY id")
    .all();
  tenancy.destinations = destinations.map((d) => d.id);
  const repos = new Map();

  // A scoped table is one with a destination_id column. SQLite matches column
  // names case-insensitively, and table_xinfo lists generated columns that
  // table_info hides, so both are checked. One that is not read through the
  // repository here, and not explicitly checksum-only, would pass the drill
  // with no tenancy check at all.
  for (const table of dataTables(raw)) {
    const columns = raw
      .prepare("PRAGMA table_xinfo(" + quoteIdent(table) + ")")
      .all()
      .map((column) => String(column.name).toLowerCase());
    if (!columns.includes("destination_id")) continue;
    if (!PROBED_TABLES.has(table) && !CHECKSUM_ONLY_TABLES.has(table)) {
      add(
        "tenancy_missing",
        "table has destination_id but no tenancy probe",
        table,
      );
    }
  }

  const paged = async (fn) => {
    const out = [];
    for (let offset = 0; ; offset += 100) {
      DB.resetInvocation();
      const page = await fn({ limit: 100, offset });
      out.push(...page);
      if (page.length < 100) return out;
    }
  };

  for (const dest of destinations) {
    DB.resetInvocation();
    const handle = await context.resolveDestination(dest.slug);
    if (!handle) {
      add("tenancy_missing", "destination did not resolve: " + dest.slug);
      continue;
    }
    const repo = context.forDestination(handle);
    repos.set(dest.id, repo);

    const count = (rows, table) => {
      tenancy.rowsRead += rows.length;
      for (const row of rows) {
        if (row.destinationId !== dest.id) {
          tenancy.crossRows++;
          add(
            "tenancy_cross",
            "row " +
              String(row.id ?? row.source) +
              " of " +
              dest.id +
              " carries " +
              String(row.destinationId),
            table,
          );
        }
      }
      return rows;
    };
    const expectKeys = (table, key, rows, where = "destination_id = ?") => {
      const expected = new Set(
        raw
          .prepare("SELECT " + key + " AS k FROM " + table + " WHERE " + where)
          .all(dest.id)
          .map((r) => r.k),
      );
      const got = new Set(rows.map((r) => r[key]));
      const missing = [...expected].filter((k) => !got.has(k));
      const extra = [...got].filter((k) => !expected.has(k));
      if (missing.length || extra.length) {
        add(
          "tenancy_missing",
          table +
            ": expected " +
            expected.size +
            " keys, got " +
            got.size +
            (missing.length
              ? "; missing " + missing.slice(0, 3).join(",")
              : "") +
            (extra.length ? "; extra " + extra.slice(0, 3).join(",") : ""),
          table,
        );
      }
    };

    // destinations has no destination_id column: its id is the tenant.
    DB.resetInvocation();
    const destination = await repo.destination.get();
    tenancy.rowsRead += destination ? 1 : 0;
    if (destination && destination.id !== dest.id) {
      tenancy.crossRows++;
      add(
        "tenancy_cross",
        "destination " + dest.id + " read as " + destination.id,
        "destinations",
      );
    }
    expectKeys(
      "destinations",
      "id",
      destination ? [destination] : [],
      "id = ?",
    );

    const categories = count(
      await paged((page) => repo.categories.list(page)),
      "categories",
    );
    expectKeys("categories", "id", categories);

    const places = count(
      await paged((page) => repo.places.list(page)),
      "places",
    );
    expectKeys("places", "id", places);

    const media = [];
    for (const place of places) {
      DB.resetInvocation();
      media.push(...(await repo.media.forPlace(place.id)));
    }
    count(media, "media");
    expectKeys("media", "id", media);

    const boats = count(
      await paged((page) => repo.boatSchedules.list(page)),
      "boat_schedules",
    );
    expectKeys("boat_schedules", "id", boats);

    const services = count(
      await paged((page) => repo.localServices.list(page)),
      "local_services",
    );
    expectKeys("local_services", "id", services);

    const guides = count(
      await paged((page) => repo.guides.list(page)),
      "guides",
    );
    expectKeys("guides", "id", guides);

    const trails = count(
      await paged((page) => repo.trails.list(page)),
      "trails",
    );
    expectKeys("trails", "id", trails);

    DB.resetInvocation();
    const tides = count(
      await repo.tideObservations.window(1, 8.64e15, 100),
      "tide_observations",
    );
    const rawTides = raw
      .prepare(
        "SELECT count(*) AS n FROM tide_observations WHERE destination_id = ?",
      )
      .get(dest.id).n;
    if (rawTides > 100) {
      // window() caps at 100: say so instead of passing a partial read.
      add(
        "tenancy_missing",
        "over 100 series, completeness not checked",
        "tide_observations",
      );
    } else {
      expectKeys("tide_observations", "id", tides);
    }

    DB.resetInvocation();
    const statuses = count(
      await repo.tideFetchStatus.list(),
      "tide_fetch_status",
    );
    expectKeys("tide_fetch_status", "source", statuses);
  }

  // Shared natural keys: positive (own row) and negative (the other id is not
  // found) checks. The A/B fixture shares the place slug, station and source.
  const placesBySlug = groupBy(
    raw
      .prepare("SELECT destination_id AS d, slug AS k, id AS v FROM places")
      .all(),
  );
  for (const [slug, byDest] of placesBySlug) {
    if (byDest.size < 2) continue;
    for (const [destId, own] of byDest) {
      const repo = repos.get(destId);
      if (!repo) continue;
      DB.resetInvocation();
      const got = await repo.places.bySlug(slug);
      tenancy.rowsRead += got ? 1 : 0;
      if (!got) {
        add(
          "tenancy_missing",
          "shared place slug " + slug + " did not resolve",
          "places",
        );
      } else if (got.destinationId !== destId) {
        tenancy.crossRows++;
        add(
          "tenancy_cross",
          "shared place slug " +
            slug +
            " resolved to " +
            String(got.destinationId),
          "places",
        );
      } else if (got.id !== own.v) {
        add(
          "tenancy_missing",
          "shared place slug " +
            slug +
            " resolved to " +
            got.id +
            ", not " +
            own.v,
          "places",
        );
      }
      for (const other of byDest.values()) {
        if (other.d === destId) continue;
        DB.resetInvocation();
        const leaked = await repo.places.byId(other.v);
        tenancy.rowsRead += leaked ? 1 : 0;
        if (leaked) {
          tenancy.crossRows++;
          add(
            "tenancy_cross",
            "byId(" + other.v + ") returned a row of another tenant",
            "places",
          );
        }
      }
    }
  }

  const tidesByStation = groupBy(
    raw
      .prepare(
        "SELECT destination_id AS d, station_id AS k, id AS v FROM tide_observations",
      )
      .all(),
  );
  for (const [station, byDest] of tidesByStation) {
    if (byDest.size < 2) continue;
    for (const destId of byDest.keys()) {
      const repo = repos.get(destId);
      if (!repo) continue;
      DB.resetInvocation();
      const latest = await repo.tideObservations.latest(station);
      tenancy.rowsRead += latest ? 1 : 0;
      // The repository orders by valid_from DESC LIMIT 1 for this tenant and
      // station; the series unique index (destination_id, station_id,
      // valid_from) leaves no tie to break. The expected id comes from the
      // restored rows, not from the fixture.
      const expectedLatest = raw
        .prepare(
          "SELECT id AS v FROM tide_observations" +
            " WHERE destination_id = ? AND station_id = ?" +
            " ORDER BY valid_from DESC LIMIT 1",
        )
        .get(destId, station);
      if (!latest) {
        add(
          "tenancy_missing",
          "shared tide station " + station + " did not resolve",
          "tide_observations",
        );
      } else if (latest.destinationId !== destId) {
        tenancy.crossRows++;
        add(
          "tenancy_cross",
          "shared tide station " +
            station +
            " resolved to " +
            String(latest.destinationId),
          "tide_observations",
        );
      } else if (latest.id !== expectedLatest?.v) {
        add(
          "tenancy_missing",
          "shared tide station " +
            station +
            " resolved to " +
            latest.id +
            ", not " +
            String(expectedLatest?.v),
          "tide_observations",
        );
      }
    }
  }

  const statusBySource = groupBy(
    raw
      .prepare(
        "SELECT destination_id AS d, source AS k, failure_reason AS v, status AS s FROM tide_fetch_status",
      )
      .all(),
  );
  for (const [source, byDest] of statusBySource) {
    if (byDest.size < 2) continue;
    for (const [destId, own] of byDest) {
      const repo = repos.get(destId);
      if (!repo) continue;
      DB.resetInvocation();
      const got = await repo.tideFetchStatus.bySource(source);
      tenancy.rowsRead += got ? 1 : 0;
      if (!got) {
        add(
          "tenancy_missing",
          "shared source " + source + " did not resolve",
          "tide_fetch_status",
        );
      } else if (got.destinationId !== destId) {
        tenancy.crossRows++;
        add(
          "tenancy_cross",
          "shared source " +
            source +
            " resolved to " +
            String(got.destinationId),
          "tide_fetch_status",
        );
      } else if (own.s === "failed" && got.failureReason !== own.v) {
        add(
          "tenancy_missing",
          "shared source " +
            source +
            " failure reason is " +
            String(got.failureReason) +
            ", not " +
            String(own.v),
          "tide_fetch_status",
        );
      }
    }
  }

  // Fixture expectations: what the seed put in each tenant, independent of
  // what the restored database happens to hold. A restore that drops tenant B
  // cannot pass by comparing A with itself.
  if (fixture) {
    for (const [destId, expected] of Object.entries(fixture.destinations)) {
      const repo = repos.get(destId);
      if (!repo) {
        add("tenancy_missing", "fixture destination missing: " + destId);
        continue;
      }

      DB.resetInvocation();
      const bySlug = await repo.places.bySlug(fixture.placeSlug);
      tenancy.rowsRead += bySlug ? 1 : 0;
      if (!bySlug) {
        add(
          "tenancy_missing",
          "fixture place slug " + fixture.placeSlug + " did not resolve",
          "places",
        );
      } else if (bySlug.destinationId !== destId) {
        tenancy.crossRows++;
        add(
          "tenancy_cross",
          "fixture place slug " +
            fixture.placeSlug +
            " resolved to " +
            String(bySlug.destinationId),
          "places",
        );
      } else if (bySlug.id !== expected.placeId) {
        add(
          "tenancy_missing",
          "fixture place slug " +
            fixture.placeSlug +
            " resolved to " +
            bySlug.id +
            ", not " +
            expected.placeId,
          "places",
        );
      }

      for (const [otherId, other] of Object.entries(fixture.destinations)) {
        if (otherId === destId) continue;
        DB.resetInvocation();
        const leaked = await repo.places.byId(other.placeId);
        tenancy.rowsRead += leaked ? 1 : 0;
        if (leaked) {
          tenancy.crossRows++;
          add(
            "tenancy_cross",
            "fixture byId(" +
              other.placeId +
              ") returned " +
              String(leaked.destinationId),
            "places",
          );
        }
      }

      DB.resetInvocation();
      const latest = await repo.tideObservations.latest(fixture.tideStation);
      tenancy.rowsRead += latest ? 1 : 0;
      if (!latest) {
        add(
          "tenancy_missing",
          "fixture tide station " + fixture.tideStation + " did not resolve",
          "tide_observations",
        );
      } else if (latest.destinationId !== destId) {
        tenancy.crossRows++;
        add(
          "tenancy_cross",
          "fixture tide station " +
            fixture.tideStation +
            " resolved to " +
            String(latest.destinationId),
          "tide_observations",
        );
      } else if (latest.id !== expected.tideId) {
        add(
          "tenancy_missing",
          "fixture tide station " +
            fixture.tideStation +
            " resolved to " +
            latest.id +
            ", not " +
            expected.tideId,
          "tide_observations",
        );
      }

      DB.resetInvocation();
      const got = await repo.tideFetchStatus.bySource(fixture.source);
      tenancy.rowsRead += got ? 1 : 0;
      if (!got) {
        add(
          "tenancy_missing",
          "fixture source " + fixture.source + " did not resolve",
          "tide_fetch_status",
        );
      } else if (got.destinationId !== destId) {
        tenancy.crossRows++;
        add(
          "tenancy_cross",
          "fixture source " +
            fixture.source +
            " resolved to " +
            String(got.destinationId),
          "tide_fetch_status",
        );
      } else if (got.failureReason !== expected.failureReason) {
        add(
          "tenancy_missing",
          "fixture source " +
            fixture.source +
            " failure reason is " +
            String(got.failureReason) +
            ", not " +
            expected.failureReason,
          "tide_fetch_status",
        );
      }
    }
  }
}

/** @param {Awaited<ReturnType<typeof runDrill>>} report */
export function formatReport(report) {
  const lines = report.failures.map(
    (f) =>
      "restore-drill: FAIL " +
      f.check +
      (f.table ? " " + f.table : "") +
      ": " +
      f.detail,
  );
  if (report.ok) {
    const tableCount = Object.keys(report.tables).length;
    const rowCount = Object.values(report.tables).reduce(
      (n, pair) => n + (pair.actual?.rows ?? pair.expected.rows),
      0,
    );
    return {
      stdout:
        "restore-drill: OK (" +
        tableCount +
        " tables, " +
        rowCount +
        " rows, crossRows " +
        report.tenancy.crossRows +
        ")",
      stderr: "",
    };
  }
  lines.push("restore-drill: FAILED (" + report.failures.length + ")");
  return { stdout: "", stderr: lines.join("\n") };
}

function parse(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--keep") opts.keep = true;
    else if (arg === "--target") opts.target = argv[++i];
    else if (arg === "--dump") opts.dump = argv[++i];
    else if (arg === "--backup") opts.backup = argv[++i];
    else if (arg === "--manifest") opts.manifest = argv[++i];
    else return "unknown argument " + arg;
  }
  if (!opts.dump && !opts.backup) return "--dump or --backup is required";
  return opts;
}

async function main(argv) {
  const parsed = parse(argv);
  if (typeof parsed === "string") {
    console.error("restore-drill: " + parsed);
    return 2;
  }
  const report = await runDrill(parsed);
  const { stdout, stderr } = formatReport(report);
  if (stdout) console.log(stdout);
  if (stderr) console.error(stderr);
  return report.exitCode;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code));
}
