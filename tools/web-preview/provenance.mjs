#!/usr/bin/env node
// Web preview provenance (Phase 04, PR 04-4).
//
// Every web-preview deploy is attributable and checkable:
//   - the export artifact is named web-export-<head sha>-preview;
//   - SHA256SUMS (GNU sha256sum format) lists every file in the export,
//     hidden files included, and the deploy job verifies it before
//     deploying: no mismatch, no missing file, no extra file;
//   - after a successful deploy a live-commit record (JSON artifact,
//     30 days) and the job summary name the commit, the export artifact
//     and its digest, and the SHA256SUMS digest.
//
// The downloaded export is data in the deploy job: a path from SHA256SUMS
// is refused when it is absolute or holds a ".." segment, symlinks are
// never followed, and error messages name the path, never file contents.
// No Cloudflare or GitHub token is read, printed or written: the record
// holds only the values it validates.
//
// Usage:
//   node tools/web-preview/provenance.mjs checksums <dist>
//   node tools/web-preview/provenance.mjs verify <dist> <sha>
//   node tools/web-preview/provenance.mjs record   env: PR_NUMBER, HEAD_SHA,
//        DEPLOYED_URL, ARTIFACT_NAME, ARTIFACT_DIGEST, DIST, RECORD_PATH,
//        GITHUB_REPOSITORY, GITHUB_SERVER_URL, GITHUB_RUN_ID,
//        GITHUB_RUN_ATTEMPT, GITHUB_STEP_SUMMARY (optional),
//        GITHUB_OUTPUT (optional)

import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

import { validatePreviewUrl } from "./preview.mjs";

/** The only web deploy profile in Phase 04. */
export const PROFILE = "preview";

/** The checksums file written into the export (GNU sha256sum format). */
export const SUMS_FILE = "SHA256SUMS";

/** The only server URL a record may name. */
const GITHUB_SERVER = "https://github.com";

const SHA_PATTERN = /^[0-9a-f]{40}$/;
const HEX256_PATTERN = /^[0-9a-f]{64}$/;
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const DIGITS_PATTERN = /^\d+$/;
const PR_PATTERN = /^[1-9]\d{0,9}$/;
const SUMS_LINE_PATTERN = /^[0-9a-f]{64}  (.+)$/;

/** Throw unless `sha` is a full lowercase-hex commit SHA, naming it only. */
function requireSha(sha, name) {
  if (typeof sha !== "string" || !SHA_PATTERN.test(sha)) {
    throw new Error(
      `web-preview: ${name} must be 40 lowercase hex characters (a commit SHA)`,
    );
  }
  return sha;
}

/** Read a required string, naming it (never printing its value). */
function requireText(value, name) {
  if (typeof value !== "string" || value === "") {
    throw new Error(`web-preview: ${name} is not set`);
  }
  return value;
}

/** Throw unless `value` is a lowercase-hex SHA-256 digest. */
function requireHex256(value, name) {
  if (typeof value !== "string" || !HEX256_PATTERN.test(value)) {
    throw new Error(
      `web-preview: ${name} must be 64 lowercase hex characters (a SHA-256 digest)`,
    );
  }
  return value;
}

/** Read digits (string or non-negative integer) as a safe integer. */
function requireDigits(value, name) {
  const raw = typeof value === "number" ? String(value) : value;
  if (typeof raw !== "string" || !DIGITS_PATTERN.test(raw)) {
    throw new Error(`web-preview: ${name} must be digits`);
  }
  const number = Number(raw);
  if (!Number.isSafeInteger(number)) {
    throw new Error(`web-preview: ${name} is too large`);
  }
  return number;
}

/** Read a positive pull request number as a number. */
function requirePr(value) {
  const raw = typeof value === "number" ? String(value) : value;
  if (typeof raw !== "string" || !PR_PATTERN.test(raw)) {
    throw new Error("web-preview: pr must be a positive integer");
  }
  return Number(raw);
}

/** The sha256 hex digest of some bytes. */
function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * The export artifact name for a commit: `web-export-<sha>-preview`.
 *
 * @param {string} sha  a 40 lowercase hex commit SHA
 * @returns {string}
 */
export function artifactName(sha) {
  return `web-export-${requireSha(sha, "sha")}-${PROFILE}`;
}

/**
 * The live-commit record artifact name: `<sha>` and the run attempt.
 *
 * The attempt is in the name so a re-run never collides with the record of
 * the run it re-runs.
 *
 * @param {string} sha        a 40 lowercase hex commit SHA
 * @param {string | number} attempt  the run attempt, digits
 * @returns {string}
 */
export function recordArtifactName(sha, attempt) {
  const commit = requireSha(sha, "sha");
  const raw = typeof attempt === "number" ? String(attempt) : attempt;
  if (typeof raw !== "string" || !DIGITS_PATTERN.test(raw)) {
    throw new Error("web-preview: attempt must be digits");
  }
  return `web-preview-live-commit-${commit}-${PROFILE}-${raw}`;
}

/**
 * Every regular file under `root`, recursively, hidden entries included.
 *
 * Returns `{ path, full }` with `path` relative to `root` in POSIX form and
 * unsorted. A symlink is never followed (it throws), and any entry that is
 * neither a directory nor a regular file throws: the export is data, not a
 * tree to trust.
 *
 * @param {string} root
 * @returns {{ path: string, full: string }[]}
 */
function walkFiles(root) {
  if (typeof root !== "string" || root === "") {
    throw new Error("web-preview: dist directory is not set");
  }
  let rootStats;
  try {
    rootStats = lstatSync(root);
  } catch {
    throw new Error(`web-preview: ${root} does not exist`);
  }
  if (rootStats.isSymbolicLink()) {
    throw new Error(`web-preview: ${root} is a symlink; refusing to follow it`);
  }
  if (!rootStats.isDirectory()) {
    throw new Error(`web-preview: ${root} is not a directory`);
  }
  const files = [];
  const visit = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const stats = lstatSync(full);
      if (stats.isSymbolicLink()) {
        throw new Error(
          `web-preview: ${full} is a symlink; refusing to follow it`,
        );
      }
      if (stats.isDirectory()) {
        visit(full);
      } else if (stats.isFile()) {
        files.push({ path: relative(root, full).split(sep).join("/"), full });
      } else {
        throw new Error(
          `web-preview: ${full} is not a regular file or directory`,
        );
      }
    }
  };
  visit(root);
  return files;
}

/** Throw for a path sha256sum would escape or read as two fields. */
function requirePlainPath(path) {
  if (/[\r\n\\]/.test(path)) {
    throw new Error(
      `web-preview: ${JSON.stringify(path)} cannot be written to ${SUMS_FILE}: a newline, carriage return or backslash would be escaped by sha256sum`,
    );
  }
  return path;
}

/**
 * Write `<dist>/SHA256SUMS` for every file in the export.
 *
 * Walks `dist` recursively (hidden files and directories included),
 * refuses symlinks and paths sha256sum would escape, sorts lines by path in
 * code-unit order, and excludes the SHA256SUMS file itself. The export must
 * exist, be non-empty and hold index.html.
 *
 * @param {string} dist  the export directory, e.g. apps/app/dist
 * @returns {{ path: string, files: number, sumsSha256: string }}
 */
export function writeChecksums(dist) {
  const files = walkFiles(dist).filter((file) => file.path !== SUMS_FILE);
  if (files.length === 0) {
    throw new Error(`web-preview: ${dist} is empty; nothing to checksum`);
  }
  if (!existsSync(join(dist, "index.html"))) {
    throw new Error(
      `web-preview: ${join(dist, "index.html")} is missing; record checksums after building the export`,
    );
  }
  const entries = files.map((file) => {
    requirePlainPath(file.path);
    return {
      path: file.path,
      line: `${sha256(readFileSync(file.full))}  ${file.path}\n`,
    };
  });
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const content = Buffer.from(
    entries.map((entry) => entry.line).join(""),
    "utf8",
  );
  const path = join(dist, SUMS_FILE);
  writeFileSync(path, content);
  return { path, files: entries.length, sumsSha256: sha256(content) };
}

/**
 * Verify `<dist>/SHA256SUMS` against the export and its stamped commit.
 *
 * Every line must parse strictly (`<64 hex>  <path>`), name no absolute
 * path and no ".." segment, and appear once; every listed file must exist
 * and match; every regular file in dist except SHA256SUMS must be listed
 * (an extra file throws); and live-commit.json must name `sha`. Error
 * messages name the path, never file contents.
 *
 * @param {string} dist
 * @param {string} sha  the PR head commit, 40 lowercase hex
 * @returns {{ files: number, sumsSha256: string }}
 */
export function verifyChecksums(dist, sha) {
  const commit = requireSha(sha, "sha");
  const sumsPath = join(dist, SUMS_FILE);
  if (!existsSync(sumsPath)) {
    throw new Error(`web-preview: ${sumsPath} is missing`);
  }
  const content = readFileSync(sumsPath);
  const sumsSha256 = sha256(content);
  const lines = content.toString("utf8").split("\n");
  if (lines[lines.length - 1] === "") {
    lines.pop();
  }
  const listed = new Map();
  for (const [index, line] of lines.entries()) {
    const match = SUMS_LINE_PATTERN.exec(line);
    if (!match) {
      throw new Error(
        `web-preview: ${SUMS_FILE} line ${index + 1} is malformed (expected "<64 hex>  <path>")`,
      );
    }
    const path = match[1];
    if (
      isAbsolute(path) ||
      path.startsWith("/") ||
      /^[A-Za-z]:[\\/]/.test(path) ||
      path.split("/").includes("..")
    ) {
      throw new Error(
        `web-preview: ${SUMS_FILE} line ${index + 1} names an unsafe path ${JSON.stringify(path)}`,
      );
    }
    if (listed.has(path)) {
      throw new Error(
        `web-preview: ${SUMS_FILE} lists ${JSON.stringify(path)} twice`,
      );
    }
    listed.set(path, line.slice(0, 64));
  }
  // Walk first: a symlink or special file anywhere in the export throws
  // before any listed file is read, so nothing behind a link is hashed.
  const walked = new Map();
  for (const file of walkFiles(dist)) {
    if (file.path === SUMS_FILE) {
      continue;
    }
    if (!listed.has(file.path)) {
      throw new Error(
        `web-preview: ${JSON.stringify(file.path)} is in the export but not listed in ${SUMS_FILE}`,
      );
    }
    walked.set(file.path, file.full);
  }
  for (const [path, hash] of listed) {
    const full = walked.get(path);
    if (full === undefined) {
      throw new Error(
        `web-preview: ${JSON.stringify(path)} is listed in ${SUMS_FILE} but missing`,
      );
    }
    // Second guard: walkFiles already refused symlinks and special files,
    // so these checks only fire if that walk ever changes.
    const stats = lstatSync(full);
    if (stats.isSymbolicLink()) {
      throw new Error(
        `web-preview: ${JSON.stringify(path)} is a symlink; refusing to follow it`,
      );
    }
    if (!stats.isFile()) {
      throw new Error(
        `web-preview: ${JSON.stringify(path)} is listed in ${SUMS_FILE} but is not a regular file`,
      );
    }
    if (sha256(readFileSync(full)) !== hash) {
      throw new Error(
        `web-preview: ${JSON.stringify(path)} does not match its ${SUMS_FILE} checksum`,
      );
    }
  }
  const livePath = join(dist, "live-commit.json");
  let live;
  try {
    live = JSON.parse(readFileSync(livePath, "utf8"));
  } catch {
    throw new Error(`web-preview: ${livePath} is missing or not valid JSON`);
  }
  if (live?.commit !== commit) {
    throw new Error("web-preview: live-commit.json names another commit");
  }
  return { files: listed.size, sumsSha256 };
}

/** Normalize an upload-artifact digest to its `sha256:<64 hex>` form. */
function requireArtifactDigest(value) {
  const raw = requireText(value, "artifactDigest");
  const hex = raw.startsWith("sha256:") ? raw.slice("sha256:".length) : raw;
  return `sha256:${requireHex256(hex, "artifactDigest")}`;
}

/** An ISO-8601 UTC timestamp from an injected clock (ms, Date or string). */
function isoUtc(now) {
  const date = now === undefined ? new Date() : new Date(now);
  if (Number.isNaN(date.getTime())) {
    throw new Error("web-preview: now is not a valid time");
  }
  return date.toISOString();
}

/**
 * Build the live-commit record (pure).
 *
 * Exactly these keys: schema, pr, commit, profile, preview_url, artifact,
 * artifact_digest, sums_sha256, run_url, run_attempt, recorded_at. Every
 * value is validated first: the artifact must be the one for `commit`, the
 * digest is normalized to `sha256:<hex>`, the repository is an owner/repo
 * slug, the server is https://github.com, and only then is anything built.
 *
 * @param {object} input
 * @returns {object}
 */
export function buildRecord(input = {}) {
  const commit = requireSha(input.commit, "commit");
  const pr = requirePr(input.pr);
  const previewUrl = validatePreviewUrl(input.previewUrl);
  const artifact = requireText(input.artifact, "artifact");
  if (artifact !== artifactName(commit)) {
    throw new Error(`web-preview: artifact must be ${artifactName(commit)}`);
  }
  const artifactDigest = requireArtifactDigest(input.artifactDigest);
  const sumsSha256 = requireHex256(input.sumsSha256, "sumsSha256");
  const runId = requireDigits(input.runId, "runId");
  const runAttempt = requireDigits(input.runAttempt, "runAttempt");
  const repository = requireText(input.repository, "repository");
  if (!REPO_PATTERN.test(repository)) {
    throw new Error("web-preview: repository must be an owner/repo slug");
  }
  const serverUrl = requireText(input.serverUrl, "serverUrl");
  if (serverUrl !== GITHUB_SERVER) {
    throw new Error(`web-preview: serverUrl must be ${GITHUB_SERVER}`);
  }
  return {
    schema: 1,
    pr,
    commit,
    profile: PROFILE,
    preview_url: previewUrl,
    artifact,
    artifact_digest: artifactDigest,
    sums_sha256: sumsSha256,
    run_url: `${serverUrl}/${repository}/actions/runs/${runId}`,
    run_attempt: runAttempt,
    recorded_at: isoUtc(input.now),
  };
}

/** The job-summary table for a record; every value is already validated. */
function summaryTable(record) {
  return [
    "### Live commit",
    "",
    "| Field | Value |",
    "| --- | --- |",
    `| PR | #${record.pr} |`,
    `| Commit | \`${record.commit}\` |`,
    `| Profile | ${record.profile} |`,
    `| Preview | ${record.preview_url} |`,
    `| Artifact | ${record.artifact} |`,
    `| Artifact digest | \`${record.artifact_digest}\` |`,
    `| SHA256SUMS digest | \`${record.sums_sha256}\` |`,
    `| Run | ${record.run_url} |`,
    `| Attempt | ${record.run_attempt} |`,
    `| Recorded at | ${record.recorded_at} |`,
    "",
  ].join("\n");
}

/**
 * Write the live-commit record from the deploy job's env.
 *
 * Reads PR_NUMBER, HEAD_SHA, DEPLOYED_URL, ARTIFACT_NAME, ARTIFACT_DIGEST,
 * DIST, RECORD_PATH, GITHUB_REPOSITORY, GITHUB_SERVER_URL, GITHUB_RUN_ID and
 * GITHUB_RUN_ATTEMPT; GITHUB_STEP_SUMMARY and GITHUB_OUTPUT are optional.
 * It first verifies the export against HEAD_SHA, so a record is never
 * written for files that do not match their checksums. Writes the record as
 * pretty JSON to RECORD_PATH, the "### Live commit" table to the summary
 * and `record-name=<artifact>` to the outputs. No token is read, and no
 * value that was not validated is printed or written.
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {object} the record
 */
export function writeRecord(env = process.env) {
  const dist = requireText(env?.DIST, "DIST");
  const sha = requireSha(requireText(env?.HEAD_SHA, "HEAD_SHA"), "HEAD_SHA");
  const attempt = requireDigits(
    requireText(env?.GITHUB_RUN_ATTEMPT, "GITHUB_RUN_ATTEMPT"),
    "GITHUB_RUN_ATTEMPT",
  );
  const { sumsSha256 } = verifyChecksums(dist, sha);
  const record = buildRecord({
    pr: requireText(env?.PR_NUMBER, "PR_NUMBER"),
    commit: sha,
    previewUrl: requireText(env?.DEPLOYED_URL, "DEPLOYED_URL"),
    artifact: requireText(env?.ARTIFACT_NAME, "ARTIFACT_NAME"),
    artifactDigest: requireText(env?.ARTIFACT_DIGEST, "ARTIFACT_DIGEST"),
    sumsSha256,
    runId: requireText(env?.GITHUB_RUN_ID, "GITHUB_RUN_ID"),
    runAttempt: attempt,
    repository: requireText(env?.GITHUB_REPOSITORY, "GITHUB_REPOSITORY"),
    serverUrl: requireText(env?.GITHUB_SERVER_URL, "GITHUB_SERVER_URL"),
    now: new Date(),
  });
  const recordPath = requireText(env?.RECORD_PATH, "RECORD_PATH");
  writeFileSync(recordPath, `${JSON.stringify(record, null, 2)}\n`);
  if (env?.GITHUB_STEP_SUMMARY) {
    appendFileSync(env.GITHUB_STEP_SUMMARY, summaryTable(record));
  }
  if (env?.GITHUB_OUTPUT) {
    appendFileSync(
      env.GITHUB_OUTPUT,
      `record-name=${recordArtifactName(sha, attempt)}\n`,
    );
  }
  return record;
}

/**
 * CLI entry: `checksums <dist>`, `verify <dist> <sha>` or `record` (env).
 *
 * Bad usage throws a usage error; the entry point prints it to stderr and
 * exits 1.
 *
 * @param {string[]} [argv]
 * @param {Record<string, string | undefined>} [env]
 */
export async function main(argv = [], env = process.env) {
  const [command, ...rest] = argv;
  if (command === "checksums") {
    if (rest.length !== 1) {
      throw new Error("web-preview: usage: provenance.mjs checksums <dist>");
    }
    const result = writeChecksums(rest[0]);
    process.stdout.write(
      `checksums: ${result.files} file(s) in ${result.path} (sha256 ${result.sumsSha256})\n`,
    );
    return { command, ...result };
  }
  if (command === "verify") {
    if (rest.length !== 2) {
      throw new Error("web-preview: usage: provenance.mjs verify <dist> <sha>");
    }
    const result = verifyChecksums(rest[0], rest[1]);
    process.stdout.write(
      `verify: ${result.files} file(s) match ${SUMS_FILE} (sha256 ${result.sumsSha256})\n`,
    );
    return { command, ...result };
  }
  if (command === "record") {
    if (rest.length !== 0) {
      throw new Error("web-preview: usage: provenance.mjs record");
    }
    return { command, record: writeRecord(env) };
  }
  throw new Error(
    "web-preview: usage: provenance.mjs checksums <dist> | verify <dist> <sha> | record",
  );
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  try {
    await main(process.argv.slice(2), process.env);
  } catch (error) {
    // Fail closed: a bad export must never look verified.
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
