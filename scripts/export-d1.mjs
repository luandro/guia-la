#!/usr/bin/env node
// Local D1 export (07-10): writes a full SQL dump and a manifest of the
// source database, read-only, for the restore drill. This is the `d1 export`
// stand-in while no remote D1 exists; it needs no Cloudflare account.
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

import { findVirtualTables } from "../tools/migration-guard/migration-guard.mjs";

import {
  buildManifest,
  dumpSql,
  DumpError,
  userObjects,
} from "./lib/d1-dump.mjs";

const utcStamp = (date) =>
  date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");

/**
 * Export a SQLite file to `<outDir>/backup-<stamp>.sql` plus
 * `.manifest.json`. The source is opened read-only and both outputs are
 * written under temporary names, renamed only once both are complete.
 *
 * @param {{ db: string; outDir: string; now?: () => Date }} opts
 * @returns {{
 *   dumpPath: string;
 *   manifestPath: string;
 *   manifest: {
 *     format: 1;
 *     createdAt: string;
 *     sqliteVersion: string;
 *     tables: Record<string, { rows: number; sha256: string }>;
 *     schema: Record<string, string>;
 *   };
 * }}
 */
export function exportD1(opts) {
  const now = opts.now ?? (() => new Date());
  const at = now();
  const base = "backup-" + utcStamp(at);
  const dumpPath = join(opts.outDir, base + ".sql");
  const manifestPath = join(opts.outDir, base + ".manifest.json");
  for (const path of [dumpPath, manifestPath]) {
    if (existsSync(path)) throw new Error("refusing to overwrite " + path);
  }
  mkdirSync(opts.outDir, { recursive: true });

  const source = new DatabaseSync(opts.db, { readOnly: true });
  let dump;
  let manifest;
  try {
    for (const object of userObjects(source)) {
      if (object.type === "table" && findVirtualTables(object.sql).length > 0) {
        throw new DumpError(
          "virtual_table",
          "cannot export virtual table " + object.name,
          object.name,
        );
      }
    }
    // One read transaction: the dump and the manifest describe one snapshot.
    source.exec("BEGIN");
    try {
      dump = dumpSql(source);
      manifest = buildManifest(source, at);
    } finally {
      source.exec("COMMIT");
    }
  } finally {
    source.close();
  }

  const suffix = process.pid + "-" + randomBytes(4).toString("hex");
  const tmpDump = join(opts.outDir, "." + base + ".sql." + suffix + ".tmp");
  const tmpManifest = join(
    opts.outDir,
    "." + base + ".manifest.json." + suffix + ".tmp",
  );
  try {
    writeFileSync(tmpDump, dump, { flag: "wx" });
    writeFileSync(tmpManifest, JSON.stringify(manifest, null, 2) + "\n", {
      flag: "wx",
    });
    renameSync(tmpDump, dumpPath);
    renameSync(tmpManifest, manifestPath);
  } catch (error) {
    for (const tmp of [tmpDump, tmpManifest]) {
      try {
        unlinkSync(tmp);
      } catch {
        // already renamed or never written
      }
    }
    throw error;
  }
  return { dumpPath, manifestPath, manifest };
}

function usage(message) {
  console.error("export-d1: " + message);
  return 2;
}

function main(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--db") opts.db = argv[++i];
    else if (arg === "--out") opts.outDir = argv[++i];
    else return usage("unknown argument " + arg);
  }
  if (!opts.db || !opts.outDir) return usage("--db and --out are required");
  try {
    const result = exportD1(opts);
    console.log("export-d1: wrote " + result.dumpPath);
    console.log("export-d1: wrote " + result.manifestPath);
    return 0;
  } catch (error) {
    console.error(
      "export-d1: " + (error instanceof Error ? error.message : String(error)),
    );
    return 2;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
