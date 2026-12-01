#!/usr/bin/env node
// Bundle secret scan (Phase 04, PR 04-5): fails when the exported web bundle
// carries a secret-shaped string or a file that must not ship. Rules live in
// bundle-rules.mjs; this file is the walk + report + exit-code shell.
//
// Usage: node tools/bundle-scan/bundle-scan.mjs [dir]
//        (default: apps/app/dist, resolved from the repo root, so the script
//         works from any cwd — including a pnpm script)
//
// Exit codes: 0 clean, 1 finding(s), 2 nothing to scan (missing/empty dir).
// The report names the file, line, column and rule — never the secret.

import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { collectEnvValues, forbiddenFiles, scanText } from "./bundle-rules.mjs";

/** Extensions scanned as text; everything else is treated as binary. */
const TEXT_EXTENSIONS = new Set([
  ".js",
  ".mjs",
  ".cjs",
  ".html",
  ".json",
  ".css",
  ".txt",
  ".svg",
  ".xml",
  ".webmanifest",
]);

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** Every file under `dir`, repo-relative to `dir`, sorted. */
function walkFiles(dir) {
  const entries = readdirSync(dir, { withFileTypes: true, recursive: true });
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    // Node 24 sets parentPath; older types may only carry `path`.
    const parent = entry.parentPath ?? entry.path;
    files.push(relative(dir, join(parent, entry.name)).split("\\").join("/"));
  }
  return files.sort();
}

function isTextFile(relPath) {
  const dot = relPath.lastIndexOf(".");
  if (dot === -1) return false;
  return TEXT_EXTENSIONS.has(relPath.slice(dot).toLowerCase());
}

export function scanBundle(dir, envValues) {
  const files = walkFiles(dir);
  const forbidden = forbiddenFiles(files);
  const forbiddenSet = new Set(forbidden.map((entry) => entry.path));
  const findings = [];
  let scanned = 0;

  for (const relPath of files) {
    if (!isTextFile(relPath) || forbiddenSet.has(relPath)) continue;
    if (!statSync(join(dir, relPath)).isFile()) continue;
    scanned += 1;
    const text = readFileSync(join(dir, relPath), "utf8");
    for (const finding of scanText(text, { envValues })) {
      findings.push({ path: relPath, ...finding });
    }
  }

  return { findings, forbidden, scanned };
}

export function main(argv = process.argv.slice(2)) {
  const requested = argv[0] ?? "apps/app/dist";
  const dir = resolve(repoRoot, requested);

  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    console.error(`bundle-scan: FAIL — directory not found: ${dir}`);
    console.error(
      "bundle-scan: run `pnpm export:web` first, or pass a bundle directory.",
    );
    return 2;
  }

  const files = walkFiles(dir);
  if (files.length === 0) {
    console.error(`bundle-scan: FAIL — no files under ${dir}`);
    console.error(
      "bundle-scan: run `pnpm export:web` first; an empty bundle is not a pass.",
    );
    return 2;
  }

  const envValues = collectEnvValues(process.env);
  const { findings, forbidden, scanned } = scanBundle(dir, envValues);

  for (const finding of findings) {
    console.log(
      `${finding.path}:${finding.line}:${finding.column} ${finding.rule}`,
    );
  }
  for (const entry of forbidden) {
    console.log(`${entry.path} forbidden-file: ${entry.reason}`);
  }

  if (findings.length > 0 || forbidden.length > 0) {
    console.log(
      `bundle-scan: FAIL — ${findings.length} finding(s) across ${scanned} text file(s), ${forbidden.length} forbidden file(s)`,
    );
    return 1;
  }

  console.log(`bundle-scan: OK — 0 findings across ${scanned} file(s)`);
  return 0;
}

// Run only as a script: tests import the exports. argv[1] is not realpath'd
// while import.meta.url is, so compare through realpathSync and keep a
// symlinked invocation working (same lesson as i18n-check's CLI test).
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  process.exitCode = main();
}
