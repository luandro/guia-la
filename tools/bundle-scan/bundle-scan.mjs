#!/usr/bin/env node
// Bundle secret scan (Phase 04, PR 04-5): fails when the exported web bundle
// carries a secret-shaped string or a file that must not ship. Rules live in
// bundle-rules.mjs; this file is the walk + report + exit-code shell.
//
// Usage: node tools/bundle-scan/bundle-scan.mjs [dir] [--env-dir <dir>]
//        (defaults: apps/app/dist and apps/app, resolved from the repo root,
//         so the script works from any cwd — including a pnpm script)
//
// The job env is the export env: a secret is only invisible to this scan if
// the export never saw it either. Alongside process.env, the dotenv files
// Expo CLI loads for a production export are read from the env dir, so a
// value that only lives in apps/app/.env.production is still caught.
//
// Every file is classified by content, not by extension: a file is text
// unless it is UTF-16 (FF FE / FE FF BOM) or its first 8192 bytes contain a
// NUL byte. A bundle can legitimately hold extensionless files
// (`.well-known/apple-app-site-association`, `.env`, `.csv`, `.md`), so an
// extension allowlist would silently skip them.
//
// Exit codes: 0 clean, 1 finding(s), 2 nothing to scan (missing/empty dir, or
// a directory where every file is binary — that is not a pass).
// The report names the file, line, column and rule — never the secret.

import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseEnv } from "node:util";

import {
  collectEnvValues,
  collectPublicValues,
  forbiddenFiles,
  scanText,
} from "./bundle-rules.mjs";

/** Bytes inspected to decide text vs binary (git's own heuristic). */
const TEXT_SNIFF_BYTES = 8192;

/**
 * Dotenv files Expo CLI loads for a production export, lowest precedence
 * first. Expo (@expo/env getEnvFiles) ranks them .env.production.local >
 * .env.local > .env.production > .env, so a later file here overwrites an
 * earlier one.
 */
const DOTENV_FILES = Object.freeze([
  ".env",
  ".env.production",
  ".env.local",
  ".env.production.local",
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

/** Return a copy of `buffer` with each 16-bit unit's bytes swapped. */
function swapBytes(buffer) {
  const swapped = Buffer.from(buffer);
  for (let i = 0; i + 1 < swapped.length; i += 2) {
    const first = swapped[i];
    swapped[i] = swapped[i + 1];
    swapped[i + 1] = first;
  }
  return swapped;
}

/**
 * Decode a file as text, or return null when it is binary. A UTF-16 BOM wins
 * over the NUL heuristic (UTF-16 ASCII is half NUL bytes); UTF-16BE is the
 * byte-swapped UTF-16LE Node can decode. A NUL byte without a BOM stays
 * binary.
 */
function readTextFile(dir, relPath) {
  const buffer = readFileSync(join(dir, relPath));
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString("utf16le");
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return swapBytes(buffer.subarray(2)).toString("utf16le");
  }
  if (buffer.subarray(0, TEXT_SNIFF_BYTES).includes(0)) return null;
  return buffer.toString("utf8");
}

/**
 * The env the export sees: dotenv files in low-to-high precedence order (the
 * same order Expo uses, so a later file overwrites an earlier one), with the
 * real process.env winning over every file. Names and values only; nothing
 * here is printed.
 */
export function loadEnv(envDir, systemEnv = process.env) {
  const fileValues = {};
  for (const name of DOTENV_FILES) {
    const path = join(envDir, name);
    if (!existsSync(path)) continue;
    try {
      Object.assign(fileValues, parseEnv(readFileSync(path, "utf8")));
    } catch {
      // Unreadable dotenv file: the export fails on it too; the scan keeps
      // the values it already has instead of crashing the gate.
    }
  }
  return { ...fileValues, ...systemEnv };
}

export function scanBundle(dir, envValues, publicValues = new Set()) {
  const files = walkFiles(dir);
  const forbidden = forbiddenFiles(files);
  const forbiddenSet = new Set(forbidden.map((entry) => entry.path));
  const findings = [];
  let scanned = 0;
  let binaries = 0;

  for (const relPath of files) {
    if (forbiddenSet.has(relPath)) continue;
    const text = readTextFile(dir, relPath);
    if (text === null) {
      binaries += 1;
      continue;
    }
    scanned += 1;
    for (const finding of scanText(text, { envValues, publicValues })) {
      findings.push({ path: relPath, ...finding });
    }
  }

  return { findings, forbidden, scanned, binaries };
}

/** ", N binary file(s) skipped" — only when there are any. */
function binaryNote(binaries) {
  return binaries > 0 ? `, ${binaries} binary file(s) skipped` : "";
}

export function main(argv = process.argv.slice(2)) {
  let requested = "apps/app/dist";
  let envDirArg = "apps/app";
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--env-dir") {
      envDirArg = argv[i + 1] ?? "";
      i += 1;
      continue;
    }
    positional.push(argv[i]);
  }
  if (positional.length > 0) requested = positional[0];

  const dir = resolve(repoRoot, requested);
  const envDir = resolve(repoRoot, envDirArg);

  if (envDirArg.length === 0) {
    console.error("bundle-scan: FAIL — --env-dir needs a directory");
    return 2;
  }

  if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    console.error(`bundle-scan: FAIL — directory not found: ${dir}`);
    console.error(
      "bundle-scan: run `pnpm export:web` first, or pass a bundle directory.",
    );
    return 2;
  }

  if (walkFiles(dir).length === 0) {
    console.error(`bundle-scan: FAIL — no files under ${dir}`);
    console.error(
      "bundle-scan: run `pnpm export:web` first; an empty bundle is not a pass.",
    );
    return 2;
  }

  const env = loadEnv(envDir);
  const envValues = collectEnvValues(env);
  const publicValues = collectPublicValues(env);
  const { findings, forbidden, scanned, binaries } = scanBundle(
    dir,
    envValues,
    publicValues,
  );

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
      `bundle-scan: FAIL — ${findings.length} finding(s) across ${scanned} text file(s), ${forbidden.length} forbidden file(s)${binaryNote(binaries)}`,
    );
    return 1;
  }

  if (scanned === 0) {
    console.error(
      `bundle-scan: FAIL — no text files under ${dir}${binaryNote(binaries)}`,
    );
    console.error(
      "bundle-scan: a directory of only binaries is not a pass; run `pnpm export:web` first.",
    );
    return 2;
  }

  console.log(
    `bundle-scan: OK — 0 findings across ${scanned} file(s)${binaryNote(binaries)}`,
  );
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
