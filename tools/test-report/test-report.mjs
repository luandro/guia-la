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
//     emits source records with file and title; legacy { name, label, issue, until }
//     records remain supported. A record applies only when its identity
//     uniquely identifies one assertion across the whole report, regardless
//     of status; the first record resolving to that assertion wins. Source
//     identity requires file, title and suites; legacy identity uses full name.
// Exit: 0 rendered; with --run, the Vitest exit status after the report is
// written (a failing run still fails the step); 2 bad input.

import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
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
  const files = (report.testResults ?? []).map((file) => ({
    file,
    assertions: (file.assertionResults ?? []).map((test) => ({ file, test })),
  }));
  const assertions = files.flatMap(({ assertions }) => assertions);
  const records = new Map();
  for (const record of quarantine) {
    const matches = assertions.filter(({ file, test }) => {
      if ("file" in record) {
        return (
          typeof record.file === "string" &&
          typeof record.title === "string" &&
          Array.isArray(record.suites) &&
          typeof file.name === "string" &&
          resolve(root, record.file) === resolve(root, file.name) &&
          test.title === record.title &&
          Array.isArray(test.ancestorTitles) &&
          record.suites.length === test.ancestorTitles.length &&
          record.suites.every((suite, i) => suite === test.ancestorTitles[i])
        );
      }
      return (
        typeof record.name === "string" &&
        typeof test.fullName === "string" &&
        test.fullName === record.name
      );
    });
    if (matches.length === 1 && !records.has(matches[0])) {
      records.set(matches[0], record);
    }
  }
  for (const { file, assertions: fileAssertions } of files) {
    const results = file.assertionResults ?? [];
    // A file can fail without a failed test: it failed to import, or a
    // beforeAll/afterAll hook threw, or the worker crashed mid-file. Vitest
    // then still lists the tests (skipped or passed). The file must count as
    // a failure and say why; its message may be an empty string.
    const explained =
      results.some((t) => t.status === "failed") && !file.message;
    if (file.status === "failed" && !explained) {
      rows.push({
        file: file.name,
        name: "(suite failed)",
        status: "failed",
        label: "failed",
        detail: file.message || "no message",
      });
    }
    for (const assertion of fileAssertions) {
      const t = assertion.test;
      const name = t.fullName ?? t.title;
      let label = t.status;
      let detail = "";
      if (t.status === "todo") {
        label = PENDING_LABEL;
      } else if (t.status === "failed") {
        detail = (t.failureMessages ?? []).join("\n") || "no message";
      } else if (t.status === "skipped") {
        // Only "skipped" is a skip; it is quarantined only with a record.
        const q = records.get(assertion);
        if (q) {
          label = "quarantined";
          detail = `${q.label ?? "quarantine"} · ${q.issue ? `issue ${q.issue}` : "issue missing"} · expires ${q.until ?? "unknown"}`;
        } else {
          label = "skipped — no quarantine record";
        }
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
        `<tr class="${esc(r.status)}"><td>${esc(relative(root, r.file))}</td><td>${esc(r.name)}</td><td>${esc(r.label)}</td><td>${esc(r.detail)}</td></tr>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>guia.la test report</title>
<style>body{font:14px system-ui;margin:2rem}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ccc;padding:.3rem .5rem;text-align:left;white-space:pre-wrap}tr.failed{background:#fdd}tr.todo,tr.skipped,tr.pending{background:#ffd}</style></head>
<body><h1>guia.la test report</h1>
<p>Commit ${esc(meta.sha ?? "local")}. <a href="playwright/index.html">Playwright E2E report</a> (open it through a server: <code>pnpm exec playwright show-report test-report/playwright</code>).</p>
<p>Vitest: ${count("passed")} passed, ${count("failed")} failed, ${count("todo") + count("pending")} pending, ${count("skipped")} skipped.</p>
<table><thead><tr><th>File</th><th>Test</th><th>Status</th><th>Detail</th></tr></thead><tbody>
${body}
</tbody></table></body></html>
`;
}

/** A stale result must never be rendered as this run's report. */
export function clearStaleResult(path) {
  rmSync(path, { force: true });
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
    clearStaleResult(json);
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
  let quarantine = [];
  if (process.argv.includes("--quarantine")) {
    try {
      quarantine = JSON.parse(readFileSync(String(qFile), "utf8"));
      if (!Array.isArray(quarantine) || String(qFile).startsWith("--"))
        throw new Error("not a JSON array");
    } catch (error) {
      console.error(`test-report: bad --quarantine file: ${error.message}`);
      process.exit(2);
    }
  }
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
