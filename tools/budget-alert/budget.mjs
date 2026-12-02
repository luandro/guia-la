#!/usr/bin/env node
// Budget alert for native EAS builds (Phase 04, PR 04-8).
//
// D-08 and D-16: the free Expo plan allows 15 Android and 15 iOS builds per
// calendar month, and the owner asked for an alert at 80% of each allowance
// (12 builds) that opens a GitHub issue labelled `budget`.
//
// The count is taken from this repository's own Actions history: a run of
// native-builds.yml whose "Submit the EAS build" step succeeded. That is a
// lower bound, not the EAS truth: a build started from a laptop or the Expo
// dashboard never shows up here, so the EAS dashboard stays authoritative and
// the issue body says so.
//
// `countSubmittedBuilds()`, `monthStart()`, `evaluate()`, `issueTitle()` and
// `issueBody()` are pure so every rule is testable; `main()` reads the env
// GitHub exposes, shells out through an injectable `gh` runner, prints the
// decision and appends it to GITHUB_OUTPUT. A failed gh call throws (the CLI
// exits 1): never report zero when the API could not be read.
//
// Usage: node tools/budget-alert/budget.mjs
//   env: GITHUB_REPOSITORY, ALLOWANCE (default 15), RATIO (default 0.8),
//        NOW (ISO instant, for tests), DRY_RUN ("1" = print, no issue),
//        GITHUB_OUTPUT (optional)

import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/**
 * The job names the native-builds.yml matrix produces, per platform.
 * budget.test.ts parses native-builds.yml and fails if these drift from it.
 */
export const BUILD_JOBS = [
  { platform: "android", jobName: "EAS build (android)" },
  { platform: "ios", jobName: "EAS build (ios)" },
];

/** The last step of the build job; its success means EAS accepted the build. */
export const SUBMIT_STEP = "Submit the EAS build";

const DEFAULT_ALLOWANCE = 15;
const DEFAULT_RATIO = 0.8;

/**
 * Days before the month start whose runs are fetched. GitHub allows a re-run
 * up to 30 days after a run was created, and a re-run that submits in this
 * month spends this month's allowance.
 */
const LOOKBACK_DAYS = 31;

/**
 * Submitted EAS builds per platform this month.
 *
 * A build counts when the job name is exactly a build leg, the job has a
 * "Submit the EAS build" step that concluded `success`, and that submit
 * completed inside the month. The submit time decides, not the run's
 * creation: a run created before midnight, or a re-run of an older run, that
 * submits this month spends this month's allowance. When the step carries no
 * completion time the job's, then the run's creation time stand in.
 * Decide-only runs, unknown job names and a failed, skipped or cancelled
 * submit count zero: the build was not spent. Pass every attempt's jobs
 * (the API's filter=all): each submitted attempt spent a build. One job id is
 * one build, so a job the API lists twice is counted once; a job without an
 * id still counts individually.
 *
 * @param {{ id: number, created_at: string }[]} runs
 * @param {Record<string, { id?: number, name: string, completed_at?: string, steps?: { name: string, conclusion: string, completed_at?: string }[] }[]>} jobsByRunId
 * @param {string} monthStartIso  first instant of the month, ISO
 * @returns {{ android: number, ios: number }}
 */
export function countSubmittedBuilds(runs, jobsByRunId, monthStartIso) {
  const since = Date.parse(monthStartIso);
  const until = Date.parse(nextMonthStart(monthStartIso));
  const counts = { android: 0, ios: 0 };
  const countedJobIds = new Set();

  for (const workflowRun of runs ?? []) {
    for (const job of jobsByRunId?.[workflowRun?.id] ?? []) {
      const leg = BUILD_JOBS.find((entry) => entry.jobName === job?.name);
      if (leg === undefined) {
        continue;
      }
      const submit = (job.steps ?? []).find(
        (step) => step?.name === SUBMIT_STEP && step.conclusion === "success",
      );
      if (submit === undefined) {
        continue;
      }
      const at = Date.parse(
        submit.completed_at ??
          job.completed_at ??
          workflowRun?.created_at ??
          "",
      );
      // An unparseable date is not "this month": skip rather than count it.
      if (Number.isFinite(at) && at >= since && at < until) {
        // filter=all can repeat a job in a page or across pages; a job id is
        // the same job, so it spent one build. Jobs without an id still
        // count, which keeps fixtures and older responses working.
        if (job.id !== undefined && job.id !== null) {
          if (countedJobIds.has(job.id)) {
            continue;
          }
          countedJobIds.add(job.id);
        }
        counts[leg.platform] += 1;
      }
    }
  }

  return counts;
}

/** The first instant of the month after `monthStartIso`, in UTC. */
function nextMonthStart(monthStartIso) {
  const start = new Date(monthStartIso);
  return new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1),
  ).toISOString();
}

/**
 * The first instant of `now`'s month, in UTC.
 *
 * UTC, never the runner's local zone: the free allowance resets on Expo's
 * month, and a runner in a negative offset would otherwise count a build from
 * the previous month as this one's.
 *
 * @param {Date} now
 * @returns {string} ISO instant, e.g. "2026-12-01T00:00:00.000Z"
 */
export function monthStart(now) {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  ).toISOString();
}

/**
 * Decide whether the counts cross the alert threshold.
 *
 * @param {{ android: number, ios: number }} counts
 * @param {{ allowance?: number, ratio?: number }} [options]
 * @returns {{ alert: boolean, threshold: number, over: string[] }}
 */
export function evaluate(
  counts,
  { allowance = DEFAULT_ALLOWANCE, ratio = DEFAULT_RATIO } = {},
) {
  // Ceil, so 80% of 15 is 12 and not 11: the alert must fire at the round
  // number the owner named, never a build later.
  const threshold = Math.ceil(allowance * ratio);
  const over = BUILD_JOBS.map((entry) => entry.platform).filter(
    (platform) => (counts?.[platform] ?? 0) >= threshold,
  );
  return { alert: over.length > 0, threshold, over };
}

/**
 * The issue title for a month. Exactly one issue per month exists, open or
 * closed, so the title is the identity the alert deduplicates on.
 *
 * @param {string} monthStartIso
 * @returns {string} "Budget alert: EAS builds YYYY-MM"
 */
export function issueTitle(monthStartIso) {
  const start = new Date(monthStartIso);
  const year = start.getUTCFullYear();
  const month = String(start.getUTCMonth() + 1).padStart(2, "0");
  return `Budget alert: EAS builds ${year}-${month}`;
}

/**
 * The issue body: what was counted, against what, and where the truth lives.
 * No secret and no env value ever reaches it.
 *
 * @param {{ android: number, ios: number }} counts
 * @param {{ threshold: number, allowance?: number }} evaluation
 * @param {string} monthLabel  "YYYY-MM"
 * @param {string} repo  "owner/name", for the absolute link an issue needs
 * @returns {string}
 */
export function issueBody(counts, evaluation, monthLabel, repo) {
  const allowance = evaluation.allowance ?? DEFAULT_ALLOWANCE;
  const { threshold } = evaluation;
  const percent = Math.round((threshold / allowance) * 100);

  return [
    `## EAS build budget alert (${monthLabel})`,
    "",
    "| Platform | Submitted | Allowance | Threshold |",
    "| --- | --- | --- | --- |",
    `| Android | ${counts.android} | ${allowance} | ${threshold} |`,
    `| iOS | ${counts.ios} | ${allowance} | ${threshold} |`,
    "",
    `The alert opens at ${threshold} builds: ${percent}% of the ${allowance} builds the free Expo plan allows per platform per calendar month (D-08, D-16).`,
    "",
    "Counts come from the `Submit the EAS build` step of submitted GitHub Actions jobs in this repository's Native builds workflow.",
    "Builds started outside this workflow (for example from a laptop or the Expo dashboard) are not counted, so the EAS dashboard is authoritative.",
    "",
    `See [the native build budget](https://github.com/${repo}/blob/main/docs/pipeline/budget.md).`,
    "",
    countsMarker(counts),
    "",
  ].join("\n");
}

/** The hidden line the next run reads to tell whether the counts moved. */
function countsMarker(counts) {
  return `<!-- budget-counts android=${counts.android} ios=${counts.ios} -->`;
}

/** The counts the latest marker in an issue body or comment recorded. */
function lastRecordedMarker(view) {
  const texts = [
    view?.body ?? "",
    ...(view?.comments ?? []).map((comment) => comment?.body ?? ""),
  ];
  let last = null;
  for (const text of texts) {
    for (const match of String(text).matchAll(
      /<!-- budget-counts android=\d+ ios=\d+ -->/g,
    )) {
      last = match[0];
    }
  }
  return last;
}

/** Run gh and return stdout. The default runner; tests inject their own. */
export function defaultRun(args, input) {
  return execFileSync("gh", args, { encoding: "utf8", input });
}

/** A positive number from env, or the default when unset. */
function numberFrom(raw, fallback, name) {
  if (raw === undefined || raw === "") {
    return fallback;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(
      `budget-alert: ${name} must be a positive number, got ${JSON.stringify(raw)}`,
    );
  }
  return value;
}

/** Parse the one-JSON-object-per-line output of `gh api --jq`. */
function parseLines(stdout) {
  const objects = [];
  for (const line of String(stdout ?? "").split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "") {
      continue;
    }
    try {
      objects.push(JSON.parse(trimmed));
    } catch (error) {
      // Fail closed: a page gh could not render is not an empty month.
      throw new Error(
        `budget-alert: gh returned a line that is not JSON: ${error.message}`,
      );
    }
  }
  return objects;
}

/** Run gh and parse its JSONL output, naming the call when it fails. */
function callLines(run, args) {
  let stdout;
  try {
    stdout = run(args);
  } catch (error) {
    throw new Error(
      `budget-alert: gh ${args[0]} ${args[1] ?? ""} failed: ${error.message}`.trim(),
    );
  }
  return parseLines(stdout);
}

/** Run a gh issue command, naming it when it fails. */
function callIssue(run, args, input) {
  try {
    return run(args, input);
  } catch (error) {
    throw new Error(
      `budget-alert: gh issue ${args[1] ?? ""} failed: ${error.message}`.trim(),
    );
  }
}

function parseIssueList(stdout) {
  try {
    const parsed = JSON.parse(String(stdout ?? "").trim() || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    throw new Error(
      `budget-alert: gh issue list returned invalid JSON: ${error.message}`,
    );
  }
}

/**
 * Count this month's submitted builds and alert at 80% of the allowance.
 *
 * @param {Record<string, string | undefined>} [env]
 * @param {(args: string[], input?: string) => string} [run]
 * @returns {{ counts: { android: number, ios: number }, evaluation: { alert: boolean, threshold: number, over: string[], allowance: number }, title?: string, action: "none" | "dry-run" | "created" | "commented" | "unchanged" }}
 */
export function main(env = process.env, run = defaultRun) {
  const repo = env.GITHUB_REPOSITORY;
  if (!repo) {
    throw new Error("budget-alert: GITHUB_REPOSITORY is not set");
  }

  const now = env.NOW ? new Date(env.NOW) : new Date();
  if (Number.isNaN(now.getTime())) {
    throw new Error(`budget-alert: NOW is not a date: ${env.NOW}`);
  }
  const allowance = numberFrom(env.ALLOWANCE, DEFAULT_ALLOWANCE, "ALLOWANCE");
  const ratio = numberFrom(env.RATIO, DEFAULT_RATIO, "RATIO");

  const start = monthStart(now);
  // Fetch runs created up to LOOKBACK_DAYS before the month: a re-run of one
  // of them can submit this month. countSubmittedBuilds then keeps only the
  // submits that completed inside the month.
  const since = new Date(Date.parse(start) - LOOKBACK_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);

  const runs = callLines(run, [
    "api",
    "--paginate",
    `repos/${repo}/actions/workflows/native-builds.yml/runs?created=>=${since}&per_page=100`,
    "--jq",
    ".workflow_runs[]",
  ]);

  const jobsByRunId = {};
  for (const workflowRun of runs) {
    jobsByRunId[workflowRun.id] = callLines(run, [
      "api",
      "--paginate",
      // filter=all: every attempt's jobs. The default, latest, would hide a
      // submit from an attempt that a re-run superseded.
      `repos/${repo}/actions/runs/${workflowRun.id}/jobs?filter=all&per_page=100`,
      "--jq",
      ".jobs[]",
    ]);
  }

  const counts = countSubmittedBuilds(runs, jobsByRunId, start);
  const evaluation = {
    ...evaluate(counts, { allowance, ratio }),
    allowance,
  };
  const monthLabel = start.slice(0, 7);

  const summary = [
    `counts=android:${counts.android},ios:${counts.ios}`,
    `alert=${evaluation.alert}`,
    `threshold=${evaluation.threshold}`,
    "",
  ].join("\n");
  process.stdout.write(summary);
  if (env.GITHUB_OUTPUT) {
    appendFileSync(env.GITHUB_OUTPUT, summary);
  }

  if (!evaluation.alert) {
    return { counts, evaluation, action: "none" };
  }

  const title = issueTitle(start);
  const body = issueBody(counts, evaluation, monthLabel, repo);

  if (env.DRY_RUN === "1") {
    process.stdout.write(`dry-run=1 title=${JSON.stringify(title)}\n`);
    return { counts, evaluation, title, action: "dry-run" };
  }

  const issues = parseIssueList(
    callIssue(run, [
      "issue",
      "list",
      "--repo",
      repo,
      "--label",
      "budget",
      // all, not open: closing the month's issue acknowledges the alert and
      // must not open a second one the next day. Later count changes still
      // comment on the closed issue.
      "--state",
      "all",
      // No --search: "Budget alert: ..." would read "alert:" as a qualifier.
      // Budget issues are few, so list them and match the title here.
      "--limit",
      "100",
      "--json",
      "number,title",
    ]),
  );
  const existing = issues.find((issue) => issue?.title === title);
  if (existing !== undefined) {
    // The workflow runs daily; once over the threshold it would comment every
    // day. Comment only when the counts moved since the last recorded marker.
    let view;
    try {
      view = JSON.parse(
        callIssue(run, [
          "issue",
          "view",
          String(existing.number),
          "--repo",
          repo,
          "--json",
          "body,comments",
        ]),
      );
    } catch (error) {
      throw new Error(
        `budget-alert: could not read issue ${existing.number}: ${error.message}`,
      );
    }
    if (lastRecordedMarker(view) === countsMarker(counts)) {
      return { counts, evaluation, title, action: "unchanged" };
    }
    // One issue per month: a second alert comments on the first, so the
    // count history stays in one thread.
    callIssue(
      run,
      [
        "issue",
        "comment",
        String(existing.number),
        "--repo",
        repo,
        "--body-file",
        "-",
      ],
      body,
    );
    return { counts, evaluation, title, action: "commented" };
  }

  callIssue(
    run,
    [
      "issue",
      "create",
      "--repo",
      repo,
      "--label",
      "budget",
      "--title",
      title,
      "--body-file",
      "-",
    ],
    body,
  );
  return { counts, evaluation, title, action: "created" };
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  try {
    main();
  } catch (error) {
    // Fail closed: a gh call that failed must not look like a quiet month.
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
