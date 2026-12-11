#!/usr/bin/env node
// Flaky-test quarantine expiry (Phase 05, PR 05-10).
//
// Failure class: a skipped or quarantined test that silently stays skipped.
// docs/quality/flaky-protocol.md allows a quarantine for at most 7 days; this
// scan makes an expired one fail the run instead of living in prose.
//
// Convention: every skip, fixme or runIf in a test file carries a line
// comment on the same line or the line directly above:
//
//   // quarantine: #<issue> since YYYY-MM-DD until YYYY-MM-DD
//
// Findings (exit 1): expired, malformed (no since, window over 7 days,
// impossible date, since in the future, until before since), missing-issue,
// unannotated (a skip with no marker), focused (.only, fit, fdescribe: always
// a finding, a marker never excuses it), orphan (a marker guarding no skip).
// One marker guards exactly one skip.
//
// The file is parsed with the TypeScript compiler, so regex literals, JSX
// text and nested templates cannot hide a call, and skip words inside
// comments, strings and templates are ignored. it.todo is NOT a skip: it runs
// nothing, hides no failure, and names unstarted work (the Phase 08 pending
// traps).
//
// "Today", since and until are UTC calendar dates.
//
// Usage: node tools/flaky-quarantine/quarantine.mjs [--root dir] [--today YYYY-MM-DD]
// Exit: 0 clean, 1 findings, 2 bad input.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";

import ts from "typescript";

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
const ROOTS = new Set([
  "it",
  "test",
  "describe",
  "suite",
  "context",
  "xit",
  "xtest",
  "xdescribe",
  "fit",
  "fdescribe",
]);
const FOCUS_ROOTS = new Set(["fit", "fdescribe"]);
const SKIP_ROOTS = new Set(["xit", "xtest", "xdescribe"]);
const SKIP_MODS = new Set(["skip", "skipIf", "fixme", "runIf"]);
const CTX_SKIP = new Set(["skip", "fixme"]);
const HINT =
  /\b(?:skip|skipIf|fixme|only|runIf|xit|xtest|xdescribe|fit|fdescribe|quarantine)\b/i;
const TRIGGER = /^quarantine\s*(?::|#|\bsince\b|\buntil\b)/i;
const MARKER =
  /^quarantine:\s*#([1-9]\d*)\s+since\s+(\d{4}-\d{2}-\d{2})\s+until\s+(\d{4}-\d{2}-\d{2})$/;

function parseDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s
    ? null
    : d;
}

function scriptKind(file) {
  if (/\.(tsx)$/.test(file)) return ts.ScriptKind.TSX;
  if (/\.(ts|mts|cts)$/.test(file)) return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

/** Root identifier and modifier names of a call target such as it.skip.each(x). */
function chain(expr) {
  const names = [];
  let e = expr;
  for (;;) {
    if (
      ts.isParenthesizedExpression(e) ||
      ts.isNonNullExpression(e) ||
      ts.isAsExpression(e)
    ) {
      e = e.expression;
    } else if (ts.isPropertyAccessExpression(e)) {
      names.push({ name: e.name.text, node: e.name });
      e = e.expression;
    } else if (ts.isElementAccessExpression(e)) {
      if (ts.isStringLiteralLike(e.argumentExpression)) {
        names.push({
          name: e.argumentExpression.text,
          node: e.argumentExpression,
        });
      }
      e = e.expression;
    } else if (ts.isCallExpression(e)) {
      e = e.expression;
    } else if (ts.isIdentifier(e)) {
      return { root: e, names };
    } else {
      return null;
    }
  }
}

/** Skip-like names a test callback receives: ctx objects and destructured skip. */
function callbackNames(fn) {
  const objs = new Set();
  const fns = new Set();
  for (const p of fn.parameters) {
    if (ts.isIdentifier(p.name)) {
      objs.add(p.name.text);
    } else if (ts.isObjectBindingPattern(p.name)) {
      for (const el of p.name.elements) {
        const prop = el.propertyName ?? el.name;
        if (
          ts.isIdentifier(el.name) &&
          ts.isIdentifier(prop) &&
          CTX_SKIP.has(prop.text)
        ) {
          fns.add(el.name.text);
        }
      }
    }
  }
  return { objs, fns };
}

function findCalls(sf) {
  const calls = [];
  const seen = new Set();
  const lineOf = (n) =>
    sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const push = (root, modNode, kind, node) => {
    const key = root.getStart(sf);
    if (seen.has(key)) return;
    seen.add(key);
    const title =
      node?.arguments[0] && ts.isStringLiteralLike(node.arguments[0])
        ? node.arguments[0].text
        : undefined;
    const suites = [];
    for (let parent = node?.parent; parent; parent = parent.parent) {
      if (!ts.isCallExpression(parent)) continue;
      const target = chain(parent.expression);
      if (
        !target ||
        !["describe", "suite", "context", "xdescribe", "fdescribe"].includes(
          target.root.text,
        )
      )
        continue;
      // Only calls inside the suite callback belong to that suite.
      if (
        !parent.arguments.some(
          (arg) =>
            (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) &&
            node.pos >= arg.pos &&
            node.end <= arg.end,
        )
      )
        continue;
      const arg = parent.arguments[0];
      suites.unshift(arg && ts.isStringLiteralLike(arg) ? arg.text : undefined);
    }
    calls.push({
      kind,
      line: lineOf(root),
      modLine: lineOf(modNode ?? root),
      title,
      suites:
        title !== undefined && suites.every((s) => s !== undefined)
          ? suites
          : undefined,
      fullName:
        title !== undefined && suites.every((s) => s !== undefined)
          ? [...suites, title].join(" ")
          : undefined,
    });
  };
  const visit = (node, ctx) => {
    if (ts.isCallExpression(node)) {
      const ch = chain(node.expression);
      if (ch && ROOTS.has(ch.root.text)) {
        const only = ch.names.find((n) => n.name === "only");
        const skip = ch.names.find((n) => SKIP_MODS.has(n.name));
        if (FOCUS_ROOTS.has(ch.root.text) || only) {
          push(ch.root, only?.node, "focused", node);
        } else if (SKIP_ROOTS.has(ch.root.text) || skip) {
          push(ch.root, skip?.node, "skip", node);
        }
        visit(node.expression, ctx);
        for (const arg of node.arguments) {
          if (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) {
            const own = callbackNames(arg);
            visit(arg, {
              objs: new Set([...ctx.objs, ...own.objs]),
              fns: new Set([...ctx.fns, ...own.fns]),
            });
          } else {
            visit(arg, ctx);
          }
        }
        return;
      }
      const callee = node.expression;
      if (
        ts.isPropertyAccessExpression(callee) &&
        CTX_SKIP.has(callee.name.text) &&
        ts.isIdentifier(callee.expression) &&
        ctx.objs.has(callee.expression.text)
      ) {
        push(callee.expression, callee.name, "skip");
      } else if (ts.isIdentifier(callee) && ctx.fns.has(callee.text)) {
        push(callee, callee, "skip");
      }
    }
    ts.forEachChild(node, (c) => visit(c, ctx));
  };
  visit(sf, { objs: new Set(), fns: new Set() });
  return calls;
}

/** Every comment in the file, found through the real token stream. */
function findComments(sf, text) {
  const out = [];
  const seen = new Set();
  const take = (ranges) => {
    for (const r of ranges ?? []) {
      if (seen.has(r.pos)) continue;
      seen.add(r.pos);
      const raw = text.slice(r.pos, r.end);
      const body = raw.startsWith("//")
        ? raw.slice(2)
        : raw.slice(2, raw.endsWith("*/") ? -2 : undefined);
      out.push({
        line: sf.getLineAndCharacterOfPosition(r.pos).line + 1,
        text: body.trim(),
      });
    }
  };
  const visit = (node) => {
    if (node.kind === ts.SyntaxKind.JsxText) return;
    // Same-line comments after a token are trailing, the rest are leading.
    take(ts.getLeadingCommentRanges(text, node.pos));
    take(ts.getTrailingCommentRanges(text, node.end));
    for (const c of node.getChildren(sf)) visit(c);
  };
  visit(sf);
  return out;
}

/** Pure scan of one file's text. Returns [{file,line,kind,message}]. */
function scan(text, file, today) {
  const now = parseDate(today);
  if (!now)
    throw new Error(
      `invalid today date "${today}": expected a real YYYY-MM-DD`,
    );
  // Cheap pre-filter: most test files mention none of these words, and
  // parsing is the slow part.
  if (!HINT.test(text)) return { findings: [], records: [] };
  const findings = [];
  const records = [];
  const add = (line, kind, message) =>
    findings.push({ file, line, kind, message });
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    scriptKind(file),
  );

  // Valid markers by line; broken ones are reported and never protect a skip.
  const markers = new Map();
  const hold = (line, m) =>
    markers.set(line, [...(markers.get(line) ?? []), m]);
  for (const c of findComments(sf, text)) {
    if (!TRIGGER.test(c.text)) continue;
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
          "quarantine marker must read: quarantine: #<issue> since YYYY-MM-DD until YYYY-MM-DD (issue number above 0)",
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
      hold(c.line, { issue, since, until, used: false, expired: true });
    } else {
      hold(c.line, { issue, since, until, used: false, expired: false });
    }
  }

  for (const call of findCalls(sf)) {
    if (call.kind === "focused") {
      add(
        call.line,
        "focused",
        "only/fit/fdescribe focuses a suite and silently drops the rest: remove it (a quarantine marker does not excuse it)",
      );
      continue;
    }
    const lines = [...new Set([call.modLine, call.line, call.line - 1])];
    const marker = lines
      .flatMap((l) => markers.get(l) ?? [])
      .find((m) => !m.used);
    if (marker) {
      marker.used = true;
      if (!marker.expired) {
        const record = {
          file,
          line: call.line,
          issue: `#${marker.issue}`,
          since: marker.since,
          until: marker.until,
        };
        if (call.title !== undefined) record.title = call.title;
        if (call.fullName !== undefined) record.fullName = call.fullName;
        if (call.suites !== undefined) record.suites = call.suites;
        records.push(record);
      }
    } else {
      add(
        call.line,
        "unannotated",
        "skip/fixme/runIf without a valid, unused quarantine marker",
      );
    }
  }
  for (const [line, list] of markers) {
    for (const m of list) {
      if (!m.used && !m.expired)
        add(line, "orphan", `quarantine #${m.issue} marks no skip or fixme`);
    }
  }
  return { findings: findings.sort((a, b) => a.line - b.line), records };
}

export function scanSource(text, file, today) {
  return scan(text, file, today).findings;
}

export function quarantineRecords(text, file, today) {
  return scan(text, file, today).records;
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

export function main({ root, today, json, log = console.log }) {
  if (!parseDate(today)) {
    log(
      `quarantine-check: invalid today date "${today}": expected a real YYYY-MM-DD`,
    );
    return 2;
  }
  const findings = scanRoot(root, today);
  if (json) {
    const records = [];
    for (const path of walk(root)) {
      records.push(
        ...quarantineRecords(
          readFileSync(path, "utf8"),
          relative(root, path),
          today,
        ),
      );
    }
    mkdirSync(dirname(json), { recursive: true });
    writeFileSync(json, `${JSON.stringify(records, null, 2)}\n`);
  }
  for (const f of findings) log(`${f.file}:${f.line}: ${f.kind}: ${f.message}`);
  if (findings.length > 0) {
    log(`quarantine-check: ${findings.length} problem(s)`);
    return 1;
  }
  log("quarantine-check: OK");
  return 0;
}

/** Parse argv; throws on a missing value, a bad date or an unknown flag. */
export function parseArgs(args, defaultToday, defaultRoot = process.cwd()) {
  const out = { root: defaultRoot, today: defaultToday };
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const value = args[i + 1];
    if (flag !== "--root" && flag !== "--today" && flag !== "--json")
      throw new Error(`unknown argument "${flag}"`);
    if (value === undefined || value.startsWith("--"))
      throw new Error(`${flag} needs a value`);
    if (flag === "--today" && !parseDate(value)) {
      throw new Error(`--today must be a real YYYY-MM-DD date, got "${value}"`);
    }
    out[flag.slice(2)] = value;
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    const { root, today, json } = parseArgs(
      process.argv.slice(2),
      new Date().toISOString().slice(0, 10),
    );
    process.exitCode = main({ root, today, json });
  } catch (err) {
    console.error(`quarantine-check: ${err.message}`);
    process.exitCode = 2;
  }
}
