#!/usr/bin/env node
// Fast-gate timing statistics (Phase 05, PR 05-10).
//
// Measures the wall-clock time of the required Fast gate from CI run JSON so
// docs/quality/budgets.md quotes a reproducible number: from the first fast
// job start to the Fast gate job end. Non-required jobs (a11y, visual) are
// excluded. A run whose Fast gate did not complete (cancelled by concurrency,
// still running) is excluded and counted, never read as zero.
//
// Usage: node tools/quality-budgets/stats.mjs [limit=20]   (needs gh auth)

import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** Job ids in ci.yml and the display-name prefix GitHub reports. */
export const FAST_JOBS = [
  { id: "secrets", prefix: "Secret scan" },
  { id: "docs", prefix: "Docs checks" },
  { id: "workspace", prefix: "Workspace checks" },
  { id: "codeql", prefix: "CodeQL analyze" },
  { id: "gate", prefix: "Fast gate" },
];

const isFast = (name) => FAST_JOBS.some((j) => name.startsWith(j.prefix));

export function percentile(values, p) {
  if (values.length === 0) throw new Error("percentile of an empty sample");
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];
}

export function summarize(values) {
  return {
    n: values.length,
    p50: percentile(values, 50),
    p95: percentile(values, 95),
    max: Math.max(...values),
  };
}

/** Seconds from the first fast job start to the Fast gate end, or null. */
export function fastGateSeconds(jobs) {
  const gate = jobs.find((j) => j.name === "Fast gate");
  if (
    !gate ||
    !gate.completedAt ||
    !["success", "failure"].includes(gate.conclusion)
  ) {
    return null;
  }
  const starts = jobs
    .filter((j) => isFast(j.name) && j.startedAt)
    .map((j) => Date.parse(j.startedAt));
  if (starts.length === 0) return null;
  return Math.round(
    (Date.parse(gate.completedAt) - Math.min(...starts)) / 1000,
  );
}

const defaultGh = (args) => execFileSync("gh", args, { encoding: "utf8" });

export function main({ gh = defaultGh, limit = 20, log = console.log }) {
  const runs = JSON.parse(
    gh([
      "run",
      "list",
      "--workflow",
      "ci.yml",
      "--limit",
      String(limit),
      "--json",
      "databaseId,event,headBranch,conclusion",
    ]),
  );
  const samples = [];
  let excluded = 0;
  for (const run of runs) {
    const { jobs } = JSON.parse(
      gh(["run", "view", String(run.databaseId), "--json", "jobs"]),
    );
    const seconds = fastGateSeconds(jobs);
    if (seconds === null) {
      excluded += 1;
      continue;
    }
    samples.push({ id: run.databaseId, event: run.event, seconds });
  }
  if (samples.length === 0) {
    log("fast-gate: no measurable run");
    return 1;
  }
  const fmt = (label, vals) => {
    const s = summarize(vals);
    log(`${label}: n ${s.n}, p50 ${s.p50}s, p95 ${s.p95}s, max ${s.max}s`);
  };
  log(
    `runs listed: ${runs.length}, runs measured: ${samples.length}, excluded: ${excluded}`,
  );
  fmt(
    "all",
    samples.map((s) => s.seconds),
  );
  for (const ev of ["push", "pull_request"]) {
    const v = samples.filter((s) => s.event === ev).map((s) => s.seconds);
    if (v.length > 0) fmt(ev, v);
  }
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = main({ limit: Number(process.argv[2] ?? 20) });
}
