#!/usr/bin/env node
// Migration guard (07-1a). Failure class it catches: a CREATE VIRTUAL TABLE
// (FTS5 and friends) in a D1 migration. D1 restricts virtual tables and they
// break export and import, so the first one must fail CI, not production.
// Comments and string literals are blanked first so SQLite's own tokenising
// rules apply: a comment is whitespace (CREATE/**/VIRTUAL still counts) and
// text inside a literal does not count. Quoting follows SQLite: '...' and
// "..." (a doubled quote escapes), \`...\` and [...] identifiers, so a "--"
// inside [a--b] is not a comment. Unterminated quotes or comments run to the
// end of the file. The scan errs on the side of MISSING a mention inside
// text, never of flagging one, so a string containing the words passes.
//
// Second rule: a migration holding both a PRAGMA and a __new_ table rebuild
// is refused. drizzle-kit wraps a rebuild in PRAGMA foreign_keys=OFF/ON;
// packages/testing/src/sql-split.ts strips PRAGMA lines (D1 rejects them),
// which would run the rebuild with foreign keys on and could cascade-delete
// child rows. Write such a change by hand instead.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Replace comments and literal contents by spaces, keeping offsets and newlines. */
function blank(sql, literals = true) {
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
    } else if (literals && sql[i] === "[") {
      const end = sql.indexOf("]", i + 1);
      const stop = end === -1 ? sql.length : end;
      out += "[" + keep(sql.slice(i + 1, stop)) + (end === -1 ? "" : "]");
      i = end === -1 ? sql.length : end + 1;
    } else if (
      literals &&
      (sql[i] === "'" || sql[i] === '"' || sql[i] === "`")
    ) {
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

export function findPragmaRebuilds(sql) {
  if (!/__new_/.test(blank(sql, false))) return [];
  const code = blank(sql);
  return [...code.matchAll(/\bPRAGMA\b/gi)].map((m) => ({
    line: code.slice(0, m.index).split("\n").length,
  }));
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
    const text = readFileSync(file, "utf8");
    const rules = [
      [
        findVirtualTables,
        "CREATE VIRTUAL TABLE is not allowed in a D1 migration",
      ],
      [
        findPragmaRebuilds,
        "PRAGMA with a __new_ table rebuild is not allowed (D1 rejects PRAGMA; write the rebuild by hand)",
      ],
    ];
    for (const [find, message] of rules) {
      for (const f of find(text)) {
        console.error(file + ":" + f.line + ": " + message);
        bad++;
      }
    }
  }
  if (bad === 0)
    console.log("migration-guard: OK (" + files.length + " file(s))");
  return bad === 0 ? 0 : 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(main(resolve(process.argv[2] ?? "packages/db/drizzle")));
}
