#!/usr/bin/env node
// Flaky-test quarantine expiry (Phase 05, PR 05-10).
//
// Failure class: a skipped or quarantined test that silently stays skipped.
// docs/quality/flaky-protocol.md allows a quarantine for at most 7 days; this
// scan makes an expired one fail the run instead of living in prose.
//
// Convention: every skip, fixme or only in a test file carries a line comment
// on the same line or the line directly above:
//
//   // quarantine: #<issue> since YYYY-MM-DD until YYYY-MM-DD
//
// Findings (exit 1): expired, malformed (no since, window over 7 days,
// impossible or future date), missing-issue, unannotated (bare skip, fixme,
// only, xit, fit...), orphan (a marker guarding no skip).
// it.todo is NOT a skip: it runs nothing, hides no failure, and names
// unstarted work (the Phase 08 pending traps). Skip words inside comments,
// strings and template literals are ignored.
//
// Usage: node tools/flaky-quarantine/quarantine.mjs [--root dir] [--today YYYY-MM-DD]

import { readdirSync } from "node:fs";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";

export const MAX_DAYS = 7;
const TEST_FILE = /\.(test|spec)\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".worktrees",
  "dist",
  ".expo",
  "coverage",
]);
const SKIP_CALL =
  /\b(?:it|test|describe|suite)\s*\.\s*(?:skip|skipIf|fixme|only)\b|\b(?:xit|xtest|xdescribe|fit|fdescribe)\s*\(/g;
const MARKER =
  /^quarantine:\s*#(\d+)\s+since\s+(\d{4}-\d{2}-\d{2})\s+until\s+(\d{4}-\d{2}-\d{2})$/;

/** Blank strings and comments (keeping newlines); collect comment text by line. */
function mask(text) {
  let code = "";
  const comments = [];
  let line = 1;
  let i = 0;
  const push = (ch) => {
    code += ch === "\n" ? "\n" : " ";
    if (ch === "\n") line += 1;
  };
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (c === "/" && n === "/") {
      let j = i;
      while (j < text.length && text[j] !== "\n") j++;
      comments.push({ line, text: text.slice(i + 2, j).trim() });
      code += " ".repeat(j - i);
      i = j;
    } else if (c === "/" && n === "*") {
      let j = text.indexOf("*/", i + 2);
      j = j === -1 ? text.length : j + 2;
      comments.push({ line, text: text.slice(i + 2, j - 2).trim() });
      for (let k = i; k < j; k++) push(text[k]);
      i = j;
    } else if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < text.length && text[j] !== c) {
        if (text[j] === "\\") j++;
        else if (c !== "`" && text[j] === "\n") break;
        j++;
      }
      j = Math.min(j + 1, text.length);
      for (let k = i; k < j; k++) push(text[k]);
      i = j;
    } else {
      code += c;
      if (c === "\n") line += 1;
      i++;
    }
  }
  return { code, comments };
}

function parseDate(s) {
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s
    ? null
    : d;
}

/** Pure scan of one file's text. Returns [{file,line,kind,message}]. */
export function scanSource(text, file, today) {
  const findings = [];
  const add = (line, kind, message) =>
    findings.push({ file, line, kind, message });
  const now = parseDate(today);
  const { code, comments } = mask(text);

  // Valid markers by line; broken ones are reported and never protect a skip.
  const valid = new Map();
  for (const c of comments) {
    if (!/^quarantine\b/i.test(c.text)) continue;
    const m = MARKER.exec(c.text);
    if (!m) {
      if (!/#\d+/.test(c.text)) {
        add(
          c.line,
          "missing-issue",
          "quarantine marker has no linked issue (#<number>)",
        );
      } else {
        add(
          c.line,
          "malformed",
          "quarantine marker must read: quarantine: #<issue> since YYYY-MM-DD until YYYY-MM-DD",
        );
      }
      continue;
    }
    const [, issue, since, until] = m;
    const s = parseDate(since);
    const u = parseDate(until);
    if (!s || !u) {
      add(c.line, "malformed", `quarantine #${issue} has an impossible date`);
    } else if (u < s) {
      add(c.line, "malformed", `quarantine #${issue} ends before it starts`);
    } else if ((u - s) / 86400000 > MAX_DAYS) {
      add(
        c.line,
        "malformed",
        `quarantine #${issue} window is longer than ${MAX_DAYS} days`,
      );
    } else if (s > now) {
      add(
        c.line,
        "malformed",
        `quarantine #${issue} starts in the future (${since})`,
      );
    } else if (u < now) {
      add(
        c.line,
        "expired",
        `quarantine #${issue} expired on ${until}: fix the test or get a recorded owner decision`,
      );
      // The skip stays covered by this marker: report the expiry once.
      valid.set(c.line, { issue, used: false, expired: true });
    } else {
      valid.set(c.line, { issue, used: false });
    }
  }
  const brokenLines = new Set(findings.map((f) => f.line));

  const lines = code.split("\n");
  lines.forEach((src, idx) => {
    const ln = idx + 1;
    SKIP_CALL.lastIndex = 0;
    if (!SKIP_CALL.test(src)) return;
    const marker = valid.get(ln) ?? valid.get(ln - 1);
    if (marker) {
      marker.used = true;
      return;
    }
    add(ln, "unannotated", "skip/fixme/only without a valid quarantine marker");
  });
  for (const [ln, m] of valid) {
    if (!m.used && !brokenLines.has(ln)) {
      add(ln, "orphan", `quarantine #${m.issue} marks no skip or fixme`);
    }
  }
  return findings.sort((a, b) => a.line - b.line);
}

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) yield* walk(join(dir, e.name));
    } else if (TEST_FILE.test(e.name)) {
      yield join(dir, e.name);
    }
  }
}

export function scanRoot(root, today) {
  const out = [];
  for (const path of walk(root)) {
    out.push(
      ...scanSource(readFileSync(path, "utf8"), relative(root, path), today),
    );
  }
  return out;
}

export function main({ root, today, log = console.log }) {
  const findings = scanRoot(root, today);
  for (const f of findings) log(`${f.file}:${f.line}: ${f.kind}: ${f.message}`);
  if (findings.length > 0) {
    log(`quarantine-check: ${findings.length} problem(s)`);
    return 1;
  }
  log("quarantine-check: OK");
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = process.argv.slice(2);
  const opt = (name, fallback) => {
    const i = args.indexOf(name);
    return i === -1 ? fallback : args[i + 1];
  };
  process.exitCode = main({
    root: opt("--root", process.cwd()),
    today: opt("--today", new Date().toISOString().slice(0, 10)),
  });
}
