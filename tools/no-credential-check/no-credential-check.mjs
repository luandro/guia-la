#!/usr/bin/env node
// No-credential-prompt check (Phase 05, PR 05-7a; D-13a approved, D-13b
// proposed): fails when any exported public page asks a visitor for a
// password, one-time code or login. Failure class: an account wall or
// credential field leaks onto a public page, which the product promises never
// to show.
//
// Usage: node tools/no-credential-check/no-credential-check.mjs [dir]
//        (default apps/app/dist, run pnpm export:web first)
// Exit codes: 0 clean, 1 finding(s), 2 nothing to check (missing dir or no
// .html page: that is not a pass).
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

const dir = resolve(process.argv[2] ?? join(root, "apps/app/dist"));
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
  for (const f of findCredentialPrompts(readFileSync(file, "utf8"))) {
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
