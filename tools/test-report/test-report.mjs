#!/usr/bin/env node
// Test report (Phase 05, PR 05-11): one folder, one link.
//
// Failure class: a PR whose test results live only in a CI log nobody opens,
// and a pending trap or quarantined test that looks like a pass. The report
// folder holds the Vitest result page and the Playwright HTML report; the CI
// job uploads it as `test-report-<sha>-<attempt>` and links it in the job
// summary and the PR.
//
//   node tools/test-report/test-report.mjs --run      run Vitest (JSON) then render
//   node tools/test-report/test-report.mjs            render from test-report/vitest.json
//
// Rendering rules:
//   - an it.todo (Vitest status "todo") shows "pending — Phase 08" (the
//     regression traps whose behaviour is not built yet);
//   - a skipped test shows its quarantine record (label, issue, expiry) when
//     --quarantine <file> supplies one, else "skipped — no quarantine record",
//     which is itself a finding to chase. tools/flaky-quarantine (PR 05-10)
//     is not on main yet; follow-up: have it emit that JSON array of
//     { name, label, issue, until }.
// Exit: 0 rendered (Vitest failures do not change it; the run exits itself),
// 2 bad input.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const PENDING_LABEL = "pending — Phase 08";

const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

/** Flatten a Vitest JSON report into rows with a display label. */
export function rowsFrom(report, quarantine = []) {
  const rows = [];
  for (const file of report.testResults ?? []) {
    for (const t of file.assertionResults ?? []) {
      const name = t.fullName ?? t.title;
      let label = t.status;
      let detail = "";
      if (t.status === "todo" || t.status === "pending") {
        // Vitest reports it.todo as "todo" and skip as "pending"/"skipped".
        if (t.status === "todo") label = PENDING_LABEL;
      }
      if (t.status === "skipped" || t.status === "pending") {
        const q = quarantine.find((r) => r.name === name);
        label = "quarantined";
        detail = q
          ? `${q.label ?? "quarantine"} · issue ${q.issue} · expires ${q.until}`
          : "skipped — no quarantine record";
      }
      rows.push({ file: file.name, name, status: t.status, label, detail });
    }
  }
  return rows;
}

export function renderHtml(report, rows, meta = {}) {
  const count = (s) => rows.filter((r) => r.status === s).length;
  const body = rows
    .map(
      (r) =>
        `<tr class="${esc(r.status)}"><td>${esc(r.file.replace(root + "/", ""))}</td><td>${esc(r.name)}</td><td>${esc(r.label)}</td><td>${esc(r.detail)}</td></tr>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>guia.la test report</title>
<style>body{font:14px system-ui;margin:2rem}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:.3rem .5rem;text-align:left}tr.failed{background:#fdd}tr.todo,tr.skipped,tr.pending{background:#ffd}</style></head>
<body><h1>guia.la test report</h1>
<p>Commit ${esc(meta.sha ?? "local")}. <a href="playwright/index.html">Playwright E2E report</a> (open it through a server: <code>pnpm exec playwright show-report test-report/playwright</code>).</p>
<p>Vitest: ${count("passed")} passed, ${count("failed")} failed, ${count("todo")} pending, ${rows.filter((r) => r.status === "skipped" || r.status === "pending").length} quarantined or skipped.</p>
<table><thead><tr><th>File</th><th>Test</th><th>Status</th><th>Detail</th></tr></thead><tbody>
${body}
</tbody></table></body></html>
`;
}

function arg(flag) {
  const i = process.argv.indexOf(flag);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

const direct =
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (direct) {
  const dir = join(root, "test-report");
  const json = join(dir, "vitest.json");
  mkdirSync(dir, { recursive: true });
  let runStatus = 0;
  if (process.argv.includes("--run")) {
    const r = spawnSync(
      "pnpm",
      [
        "exec",
        "vitest",
        "run",
        "--reporter=default",
        "--reporter=json",
        `--outputFile.json=${json}`,
      ],
      { cwd: root, stdio: "inherit" },
    );
    runStatus = r.status ?? 1;
  }
  if (!existsSync(json)) {
    console.error(`test-report: no ${json} (run with --run)`);
    process.exit(2);
  }
  const qFile = arg("--quarantine");
  const quarantine = qFile ? JSON.parse(readFileSync(qFile, "utf8")) : [];
  const report = JSON.parse(readFileSync(json, "utf8"));
  const rows = rowsFrom(report, quarantine);
  writeFileSync(
    join(dir, "index.html"),
    renderHtml(report, rows, { sha: process.env.GITHUB_SHA }),
  );
  console.log(
    `test-report: ${rows.length} Vitest rows -> test-report/index.html`,
  );
  // A failing Vitest run still fails this step, after the report exists.
  process.exit(runStatus);
}
