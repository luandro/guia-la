#!/usr/bin/env node
// No-credential-prompt check (Phase 05, PR 05-7a; D-13a approved, D-13b
// proposed): fails when any exported public page asks a visitor for a
// password, one-time code or login. Failure class: an account wall or
// credential field leaks onto a public page, which the product promises never
// to show.
//
// Usage: node tools/no-credential-check/no-credential-check.mjs [dir] [--allowlist <file>]
//        (default dir apps/app/dist, run pnpm export:web first; default
//        allowlist tools/no-credential-check/allowlist.json)
// Allowlist: { "entries": [{ "phrase": "<exact visible text>", "reason": "<why>" }] };
// every entry needs a non-empty phrase and reason, else exit 2.
// Exit codes: 0 clean, 1 finding(s), 2 nothing to check (missing dir or no
// .html page: that is not a pass) or an invalid allowlist.
// Output: <file>:<line>: <rule> — <snippet>

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { findCredentialPrompts } from "./no-credential-rules.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// Symlinks are skipped (a broken link or a cycle must not crash the walk or
// read outside the export).
function htmlFiles(dir) {
  const out = [];
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) out.push(...htmlFiles(path));
    else if (entry.isFile() && entry.name.endsWith(".html")) out.push(path);
  }
  return out;
}

const args = process.argv.slice(2);
let allowlistExplicit = false;
let allowlistPath = join(
  dirname(fileURLToPath(import.meta.url)),
  "allowlist.json",
);
const positional = [];
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === "--allowlist") {
    allowlistPath = resolve(args[(i += 1)] ?? "");
    allowlistExplicit = true;
  } else positional.push(args[i]);
}

function loadAllowlist(path) {
  if (!existsSync(path)) {
    if (!allowlistExplicit) return [];
    console.error(`no-credential-check: allowlist not found: ${path}`);
    process.exit(2);
  }
  let entries;
  try {
    entries = JSON.parse(readFileSync(path, "utf8")).entries;
  } catch (error) {
    console.error(
      `no-credential-check: unreadable allowlist ${path}: ${error.message}`,
    );
    process.exit(2);
  }
  const valid =
    Array.isArray(entries) &&
    entries.every(
      (e) =>
        e &&
        typeof e.phrase === "string" &&
        e.phrase.trim() !== "" &&
        typeof e.reason === "string" &&
        e.reason.trim() !== "",
    );
  if (!valid) {
    console.error(
      `no-credential-check: invalid allowlist ${path}: every entry needs a non-empty phrase and reason`,
    );
    process.exit(2);
  }
  return entries;
}
const allowlist = loadAllowlist(allowlistPath);

const dir = resolve(positional[0] ?? join(root, "apps/app/dist"));
if (!existsSync(dir) || !statSync(dir).isDirectory()) {
  console.error(`no-credential-check: not a directory: ${dir}`);
  process.exit(2);
}
const files = htmlFiles(dir);
if (files.length === 0) {
  console.error(`no-credential-check: no .html pages under ${dir}`);
  process.exit(2);
}

let failures = 0;
for (const file of files) {
  for (const f of findCredentialPrompts(readFileSync(file, "utf8"), {
    allowlist,
  })) {
    failures += 1;
    console.log(`${relative(dir, file)}:${f.line}: ${f.rule} — ${f.snippet}`);
  }
}
if (failures > 0) {
  console.error(
    `no-credential-check: FAILED, ${failures} finding(s) in ${files.length} page(s)`,
  );
  process.exit(1);
}
console.log(
  `no-credential-check: OK, ${files.length} page(s), no credential prompt`,
);
