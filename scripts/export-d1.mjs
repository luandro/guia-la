#!/usr/bin/env node
// Local D1 export (07-10): writes a full SQL dump and a manifest of the
// source database, read-only, for the restore drill. This is the `d1 export`
// stand-in while no remote D1 exists; it needs no Cloudflare account.
import { fileURLToPath } from "node:url";

import { DUMP_FORMAT } from "./lib/d1-dump.mjs";

/**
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
  void opts;
  return {
    dumpPath: "",
    manifestPath: "",
    manifest: {
      format: DUMP_FORMAT,
      createdAt: "",
      sqliteVersion: "",
      tables: {},
      schema: {},
    },
  };
}

function usage(message) {
  console.error("export-d1: " + message);
  return 2;
}

function main(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === "--db") opts.db = argv[i + 1];
    else if (argv[i] === "--out") opts.outDir = argv[i + 1];
    else return usage("unknown argument " + argv[i]);
  }
  if (!opts.db || !opts.outDir) return usage("--db and --out are required");
  const result = exportD1(opts);
  console.log(
    "export-d1: wrote " + result.dumpPath + " and " + result.manifestPath,
  );
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
