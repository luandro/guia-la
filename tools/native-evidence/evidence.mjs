#!/usr/bin/env node
// Native build evidence (Phase 04, PR 04-10).
//
// native-builds.yml submits EAS builds with `--no-wait`, so at submit time
// there is no binary and no checksum: the build object `eas build --json`
// prints is all the evidence that exists. This tool turns that output into a
// small, reviewable file and a job-summary table that tie the build to the
// run and the commit that asked for it.
//
// The record is an ALLOWLIST. EAS adds fields over time (messages, actors,
// signed artifact URLs, log files), and an evidence file that copies them
// would leak signed links and personal data into CI artifacts. Only the
// fields named in `evidenceRecords()` reach disk; everything else is dropped
// even when EAS sends it.
//
// `evidenceRecords()` and `summaryMarkdown()` are pure so every rule is
// testable; `main()` reads the env the workflow exposes, fails closed on any
// malformed or mismatched input, writes EVIDENCE_OUT, appends the summary to
// GITHUB_STEP_SUMMARY and prints one line.
//
// Usage: node tools/native-evidence/evidence.mjs
//   env: BUILD_JSON (path to the eas --json output), EVIDENCE_OUT (path to
//        write), GITHUB_SHA, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT,
//        GITHUB_REPOSITORY, PLATFORM, PROFILE, PR_HEAD_SHA (optional, the
//        pull request head), GITHUB_STEP_SUMMARY (optional)

import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

/** A build id is a UUID; anything else cannot address a build page. */
const BUILD_ID_PATTERN = /^[0-9a-f-]{36}$/i;

/** Owner and project slug segments that can go into a URL unescaped. */
const URL_SEGMENT_PATTERN = /^[A-Za-z0-9._-]+$/;

/**
 * Parse the EAS `--json` output into an array of build objects.
 *
 * `--json` prints an array; a single build is wrapped so one build and many
 * take the same path. Anything that is not a build object fails closed: an
 * empty or unreadable submission must not look like a successful one.
 *
 * @param {string | unknown} input  raw JSON text, or an already-parsed value
 * @returns {Record<string, unknown>[]}
 */
export function parseBuilds(input) {
  let parsed = input;
  if (typeof input === "string") {
    try {
      parsed = JSON.parse(input);
    } catch (error) {
      throw new Error(
        `native-evidence: BUILD_JSON is not valid JSON: ${error.message}`,
      );
    }
  }

  if (Array.isArray(parsed)) {
    if (parsed.length === 0) {
      throw new Error("native-evidence: EAS returned no builds");
    }
    return parsed;
  }
  if (parsed !== null && typeof parsed === "object") {
    return [parsed];
  }
  throw new Error(
    "native-evidence: EAS output must be a build object or an array of build objects",
  );
}

/**
 * The build page URL, or undefined when any part cannot be trusted.
 *
 * Only a UUID id and plain owner/slug segments compose: a malformed value
 * must not be pasted into a link a reviewer is expected to click.
 *
 * @param {Record<string, unknown>} build
 * @returns {string | undefined}
 */
function buildPageUrl(build) {
  const id = build?.id;
  const owner = build?.app?.ownerAccount?.name;
  const slug = build?.app?.slug;
  if (
    typeof id !== "string" ||
    !BUILD_ID_PATTERN.test(id) ||
    typeof owner !== "string" ||
    !URL_SEGMENT_PATTERN.test(owner) ||
    typeof slug !== "string" ||
    !URL_SEGMENT_PATTERN.test(slug)
  ) {
    return undefined;
  }
  return `https://expo.dev/accounts/${owner}/projects/${slug}/builds/${id}`;
}

/**
 * Copy `value` onto `target` when it is a plain string, number or boolean.
 * Anything else (an object or array EAS might start returning) is dropped,
 * so the allowlist cannot carry nested data in under an allowed key.
 */
function put(target, key, value) {
  if (["string", "number", "boolean"].includes(typeof value)) {
    target[key] = value;
  }
}

/**
 * Turn parsed builds into evidence records, validating as it goes.
 *
 * Every rule fails closed. A build for another platform or another profile,
 * a build without an id, or an empty submission means the workflow asked for
 * something other than what EAS returned, and a green job over that would be
 * false evidence.
 *
 * @param {string | unknown} builds  EAS `--json` output, raw or parsed
 * @param {{ sha: string, runId: string, runAttempt: string, repository: string, platform: string, profile: string }} context
 * @returns {Record<string, unknown>[]}
 */
export function evidenceRecords(builds, context) {
  const parsed = parseBuilds(builds);
  const expectedPlatform = String(context?.platform ?? "").toLowerCase();

  return parsed.map((build, index) => {
    if (build === null || typeof build !== "object") {
      throw new Error(
        `native-evidence: build ${index} is not an object, so it has no id`,
      );
    }

    const id = build.id;
    if (typeof id !== "string" || id === "") {
      throw new Error(`native-evidence: build ${index} has no id`);
    }

    const platform = String(build.platform ?? "").toLowerCase();
    if (platform !== expectedPlatform) {
      throw new Error(
        `native-evidence: build ${id} is for platform ${JSON.stringify(build.platform ?? "")}, expected ${JSON.stringify(context?.platform ?? "")}`,
      );
    }

    if (build.buildProfile !== context?.profile) {
      throw new Error(
        `native-evidence: build ${id} used profile ${JSON.stringify(build.buildProfile ?? "")}, expected ${JSON.stringify(context?.profile ?? "")}`,
      );
    }

    // EAS reads `git rev-parse HEAD` in the checkout, which is GITHUB_SHA on
    // every trigger (the merge commit on a pull request). Anything else ties
    // the build to the wrong commit: fail rather than record it.
    if (build.gitCommitHash !== context?.sha) {
      throw new Error(
        `native-evidence: build ${id} was built from commit ${JSON.stringify(build.gitCommitHash ?? null)}, expected ${JSON.stringify(context?.sha ?? "")}`,
      );
    }

    const record = {};
    put(record, "id", id);
    put(record, "platform", platform);
    put(record, "buildProfile", build.buildProfile);
    put(record, "status", build.status);
    put(record, "distribution", build.distribution);
    put(record, "isForIosSimulator", build.isForIosSimulator);
    put(record, "sdkVersion", build.sdkVersion);
    put(record, "appVersion", build.appVersion);
    put(record, "appBuildVersion", build.appBuildVersion);
    put(record, "gitCommitHash", build.gitCommitHash);
    put(record, "createdAt", build.createdAt);
    put(record, "expirationDate", build.expirationDate);
    put(record, "buildPageUrl", buildPageUrl(build));
    record.workflow = {
      sha: context?.sha,
      runId: context?.runId,
      runAttempt: context?.runAttempt,
      repository: context?.repository,
    };
    // On a pull request, sha is GitHub's merge commit; reviewers look for the
    // head commit, so record it too when there is one.
    if (typeof context?.prHeadSha === "string" && context.prHeadSha !== "") {
      record.workflow.prHeadSha = context.prHeadSha;
    }
    record.commitMatches = build.gitCommitHash === context?.sha;

    return record;
  });
}

/** Make a value safe for one markdown table cell. */
function escapeCell(value) {
  // Backslashes first: escaping only the pipe would turn "\\|" into "\\\\|",
  // a literal backslash followed by a live cell delimiter.
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/\r\n|\r|\n/g, " ");
}

/**
 * The job-summary table: what was built, from which commit, and where.
 *
 * The checksum line is part of the summary on purpose: a reviewer who finds
 * no checksum must learn here that a `--no-wait` submission cannot have one
 * yet, rather than assume the evidence is incomplete.
 *
 * @param {Record<string, unknown>[]} records
 * @returns {string}
 */
export function summaryMarkdown(records) {
  const rows = (records ?? []).map((record) => {
    const sha =
      typeof record?.gitCommitHash === "string"
        ? record.gitCommitHash.slice(0, 7)
        : "";
    const page =
      typeof record?.buildPageUrl === "string"
        ? `[${escapeCell(record.id)}](${escapeCell(record.buildPageUrl)})`
        : "not available";
    return `| ${escapeCell(record?.platform)} | ${escapeCell(record?.buildProfile)} | ${escapeCell(record?.status)} | ${page} | ${escapeCell(sha)} | ${record?.commitMatches === true ? "yes" : "no"} |`;
  });

  return [
    "### Native build evidence",
    "",
    "| Platform | Profile | Status | Build page | Commit | Commit matches |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
    "The binary checksum is not available at submit time: builds run with `--no-wait`, so the checksum is recorded once the build finishes (see `docs/pipeline/retention.md`).",
    "",
  ].join("\n");
}

const REQUIRED_ENV = [
  "BUILD_JSON",
  "EVIDENCE_OUT",
  "GITHUB_SHA",
  "GITHUB_RUN_ID",
  "GITHUB_RUN_ATTEMPT",
  "GITHUB_REPOSITORY",
  "PLATFORM",
  "PROFILE",
];

/**
 * Write the evidence file and the job summary for this run.
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {Record<string, unknown>[]} the records written
 */
export function main(env = process.env) {
  for (const name of REQUIRED_ENV) {
    if (!env[name]) {
      throw new Error(`native-evidence: ${name} is not set`);
    }
  }

  const context = {
    sha: env.GITHUB_SHA,
    runId: env.GITHUB_RUN_ID,
    runAttempt: env.GITHUB_RUN_ATTEMPT,
    repository: env.GITHUB_REPOSITORY,
    platform: env.PLATFORM,
    profile: env.PROFILE,
    prHeadSha: env.PR_HEAD_SHA ?? "",
  };

  const records = evidenceRecords(
    readFileSync(env.BUILD_JSON, "utf8"),
    context,
  );

  writeFileSync(env.EVIDENCE_OUT, `${JSON.stringify(records, null, 2)}\n`);
  if (env.GITHUB_STEP_SUMMARY) {
    // Append: the summary file is shared by every step of the job.
    appendFileSync(env.GITHUB_STEP_SUMMARY, summaryMarkdown(records));
  }

  const matches = records.every((record) => record.commitMatches);
  process.stdout.write(
    `evidence: ${records.length} build(s), commit matches: ${matches ? "yes" : "no"}\n`,
  );

  return records;
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  try {
    main();
  } catch (error) {
    // Fail closed: a submission that cannot be evidenced must not pass.
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
