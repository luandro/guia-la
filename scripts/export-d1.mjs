#!/usr/bin/env node
// Local D1 export (07-10): writes a full SQL dump and a manifest of the
// source database, read-only, for the restore drill. This is the `d1 export`
// stand-in while no remote D1 exists; it needs no Cloudflare account.
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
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
 * Export a SQLite file to `<outDir>/backup-<stamp>/` holding
 * `backup-<stamp>.sql` and `.manifest.json`. The source is opened read-only.
 * Both files are written, private, into a temporary directory next to the
 * final name, and published with ONE rename of that directory: a reader never
 * sees half a backup, and a concurrent export of the same stamp refuses
 * instead of overwriting.
 *
 * @param {{ db: string; outDir: string; now?: () => Date; beforePublish?: () => void }} opts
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
  mkdirSync(opts.outDir, { recursive: true });
  const finalDir = join(opts.outDir, base);
  const dumpPath = join(finalDir, base + ".sql");
  const manifestPath = join(finalDir, base + ".manifest.json");

  const source = new DatabaseSync(opts.db, { readOnly: true });
  let dump;
  let manifest;
  try {
    // One read transaction: the dump, the manifest and the virtual-table
    // guard describe one snapshot.
    source.exec("BEGIN");
    try {
      for (const object of userObjects(source)) {
        if (
          object.type === "table" &&
          findVirtualTables(object.sql).length > 0
        ) {
          throw new DumpError(
            "virtual_table",
            "cannot export virtual table " + object.name,
            object.name,
          );
        }
      }
      dump = dumpSql(source);
      manifest = buildManifest(source, at);
    } finally {
      source.exec("COMMIT");
    }
  } finally {
    source.close();
  }

  const suffix = process.pid + "-" + randomBytes(4).toString("hex");
  const tmpDir = join(opts.outDir, "." + base + "." + suffix + ".tmp");
  // Private from creation: the dump holds every tenant's data.
  mkdirSync(tmpDir, { mode: 0o700 });
  chmodSync(tmpDir, 0o700);
  let published = false;
  try {
    const tmpDump = join(tmpDir, base + ".sql");
    const tmpManifest = join(tmpDir, base + ".manifest.json");
    writeFileSync(tmpDump, dump, { flag: "wx", mode: 0o600 });
    writeFileSync(tmpManifest, JSON.stringify(manifest, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    chmodSync(tmpDump, 0o600);
    chmodSync(tmpManifest, 0o600);

    if (existsSync(finalDir)) {
      throw new Error("refusing to overwrite " + finalDir);
    }
    // Test-only seam: a test creates the final directory here, after the
    // pre-check, to exercise the rename-failure branch deterministically.
    opts.beforePublish?.();
    try {
      // Atomic and exclusive for the pair: one directory rename.
      renameSync(tmpDir, finalDir);
    } catch (error) {
      if (existsSync(finalDir)) {
        throw new Error("refusing to overwrite " + finalDir);
      }
      throw error;
    }
    published = true;
  } finally {
    // Remove only this attempt's own temporary directory.
    if (!published) rmSync(tmpDir, { recursive: true, force: true });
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
  // Test-only clock override: the CLI collision test needs two runs in the
  // same UTC second, which wall time cannot guarantee.
  const stamp = process.env.EXPORT_D1_NOW;
  const now = stamp ? () => new Date(stamp) : undefined;
  try {
    const result = exportD1({ ...opts, now });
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
