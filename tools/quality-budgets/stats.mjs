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
  { id: "gitleaks", prefix: "Secret scan (gitleaks)" },
  { id: "dependency-review", prefix: "Dependency review" },
  { id: "e2e", prefix: "E2E (Playwright)" },
  { id: "gate", prefix: "Fast gate" },
];

const isFast = (name) => FAST_JOBS.some((j) => name.startsWith(j.prefix));

export function percentile(values, p) {
  if (values.length === 0) throw new Error("percentile of an empty sample");
  if (!(p > 0 && p <= 100))
    throw new Error(`percentile p must be in (0, 100], got ${p}`);
  const sorted = [...values].sort((a, b) => a - b);
  // Multiply before dividing: (p / 100) * n rounds up for some integers.
  return sorted[Math.max(0, Math.ceil((p * sorted.length) / 100) - 1)];
}

export function summarize(values) {
  return {
    n: values.length,
    p50: percentile(values, 50),
    p95: percentile(values, 95),
    max: Math.max(...values),
  };
}

/** Epoch ms, or null for a missing, unparseable or Go zero-time stamp. */
const stamp = (v) => {
  const n = Date.parse(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Seconds from the first fast job start to the Fast gate end, or null. */
export function fastGateSeconds(jobs) {
  const gate = jobs.find((j) => j.name === "Fast gate");
  if (!gate || !["success", "failure"].includes(gate.conclusion)) return null;
  const end = stamp(gate.completedAt);
  const starts = jobs
    .filter((j) => j.name !== "Fast gate" && isFast(j.name))
    .map((j) => stamp(j.startedAt))
    .filter((n) => n !== null);
  if (end === null || starts.length === 0) return null;
  const seconds = Math.round((end - Math.min(...starts)) / 1000);
  return seconds >= 0 ? seconds : null;
}

/** A positive integer run count; the default is 20. */
export function parseLimit(value) {
  if (value === undefined) return 20;
  const text = String(value);
  if (!/^[1-9]\d*$/.test(text))
    throw new Error(`limit must be a positive integer, got "${text}"`);
  return Number(text);
}

const defaultGh = (args) => execFileSync("gh", args, { encoding: "utf8" });

export function main({ gh = defaultGh, limit = 20, log = console.log }) {
  try {
    limit = parseLimit(limit);
  } catch (err) {
    log(`fast-gate: ${err.message}`);
    return 2;
  }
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
  process.exitCode = main({ limit: process.argv[2] });
}
