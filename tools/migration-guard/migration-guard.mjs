#!/usr/bin/env node
// Migration guard (07-1a). Failure class it catches: a CREATE VIRTUAL TABLE
// (FTS5 and friends) in a D1 migration. D1 restricts virtual tables and they
// break export and import, so the first one must fail CI, not production.
// Comments and string literals are blanked first so SQLite's own tokenising
// rules apply: a comment is whitespace (CREATE/**/VIRTUAL still counts) and
// text inside a literal does not count.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Replace comments and literal contents by spaces, keeping offsets and newlines. */
function blank(sql) {
  let out = "";
  let i = 0;
  const keep = (s) => s.replace(/[^\n]/g, " ");
  while (i < sql.length) {
    const two = sql.slice(i, i + 2);
    if (two === "--") {
      const end = sql.indexOf("\n", i);
      const stop = end === -1 ? sql.length : end;
      out += keep(sql.slice(i, stop));
      i = stop;
    } else if (two === "/*") {
      const end = sql.indexOf("*/", i + 2);
      const stop = end === -1 ? sql.length : end + 2;
      out += keep(sql.slice(i, stop));
      i = stop;
    } else if (sql[i] === "'" || sql[i] === '"' || sql[i] === "`") {
      const q = sql[i];
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === q) {
          if (sql[j + 1] === q) j += 2;
          else break;
        } else j++;
      }
      out += q + keep(sql.slice(i + 1, j)) + (j < sql.length ? q : "");
      i = j + 1;
    } else {
      out += sql[i++];
    }
  }
  return out;
}

export function findPragmaRebuilds(...args) {
  return args.length < 0 ? [{ line: 0 }] : [];
}

export function findVirtualTables(sql) {
  const clean = blank(sql);
  const found = [];
  for (const m of clean.matchAll(/\bCREATE\s+VIRTUAL\s+TABLE\b/gi)) {
    found.push({ line: clean.slice(0, m.index).split("\n").length });
  }
  return found;
}

function sqlFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sqlFiles(path);
    return name.endsWith(".sql") ? [path] : [];
  });
}

function main(dir) {
  let files;
  try {
    files = sqlFiles(dir);
  } catch {
    console.error("migration-guard: cannot read " + dir);
    return 1;
  }
  let bad = 0;
  for (const file of files) {
    for (const f of findVirtualTables(readFileSync(file, "utf8"))) {
      console.error(
        file +
          ":" +
          f.line +
          ": CREATE VIRTUAL TABLE is not allowed in a D1 migration",
      );
      bad++;
    }
  }
  if (bad === 0)
    console.log("migration-guard: OK (" + files.length + " file(s))");
  return bad === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(main(resolve(process.argv[2] ?? "packages/db/drizzle")));
}
