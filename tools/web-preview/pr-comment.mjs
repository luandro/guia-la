#!/usr/bin/env node
// Sticky web-preview PR comment (Phase 04, PR 04-3).
//
// One comment per pull request, edited in place on every push (never a
// second one). It names the preview URL, the commit that preview serves, the
// workflow run, the web export artifact, the CI test report artifact when one
// exists for that commit, and its known limitations. The last line records
// the state as JSON:
//
//   <!-- web-preview-state: {"url":"<url>","commit":"<sha>"} -->
//
// or `<!-- web-preview-state: null -->`. The state is the last preview a
// deploy proved live or a run observed serving a commit, so an updating or
// stale comment can never present an older preview as the current one; a
// deploy that fails keeps the old state and says so. Updating and stale
// bodies read `<url>/live-commit.json` first, so they name the commit the
// preview really serves rather than the one the state line last saw.
//
// Three modes, run by the three comment jobs of .github/workflows/
// web-preview.yml:
//   pending  before build/deploy: mark the comment as updating
//   result   after them: current on success, stale on a failed export/deploy
//   closed   after the delete: removed, or removal failed
//
// Every run re-reads the PR first and writes nothing when it is not the run
// for the PR's current state (obsolete run): the newer run owns the comment.
// The GITHUB_TOKEN is sent only as a bearer header to the GitHub API and is
// never printed; the body holds only validated URLs, SHAs, numbers and fixed
// English text, never PR titles, branch names, bodies or env values.
//
// Usage:
//   node tools/web-preview/pr-comment.mjs pending|result|closed
//     env: PR_NUMBER, GITHUB_REPOSITORY, GITHUB_TOKEN, GITHUB_SERVER_URL,
//          GITHUB_RUN_ID, HEAD_SHA (pending/result),
//          BUILD_RESULT, DEPLOY_RESULT, DEPLOYED_URL, EXPORT_ARTIFACT_URL
//          (result), REMOVE_RESULT (closed)

import { pathToFileURL } from "node:url";

import { validatePreviewUrl } from "./preview.mjs";

/** First line of the sticky comment body. */
export const MARKER = "<!-- guia-la-web-preview -->";

/** The only API host this tool talks to. */
const API = "https://api.github.com";

/** The only server URL accepted; the run link is built from it. */
const GITHUB_SERVER = "https://github.com";

/** The login and type of the comment author this tool may edit. */
const BOT_LOGIN = "github-actions[bot]";
const BOT_TYPE = "Bot";

/** The CI workflow whose test-report artifact is linked. */
const CI_WORKFLOW = ".github/workflows/ci.yml";

const SHA_PATTERN = /^[0-9a-f]{40}$/;
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const PR_NUMBER_PATTERN = /^[1-9]\d{0,9}$/;
const RUN_ID_PATTERN = /^\d+$/;
const JOB_RESULTS = new Set(["success", "failure", "cancelled", "skipped"]);

/** Timeout for every GitHub API call, in ms. */
const FETCH_TIMEOUT_MS = 10_000;

/** The state line's prefix and suffix; its payload is JSON or `null`. */
const STATE_PREFIX = "<!-- web-preview-state: ";
const STATE_SUFFIX = " -->";

/** A printable message from a thrown value. */
function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

/** Read a required env value, naming it (never printing its value). */
function requireEnv(env, name) {
  const value = env?.[name];
  if (typeof value !== "string" || value === "") {
    throw new Error(`pr-comment: ${name} is not set`);
  }
  return value;
}

/** Read PR_NUMBER as a positive integer string. */
function requirePrNumber(env) {
  const value = requireEnv(env, "PR_NUMBER");
  if (!PR_NUMBER_PATTERN.test(value)) {
    throw new Error("pr-comment: PR_NUMBER must be a positive integer");
  }
  return value;
}

/** Read GITHUB_REPOSITORY as an owner/repo slug. */
function requireRepo(env) {
  const repo = requireEnv(env, "GITHUB_REPOSITORY");
  if (!REPO_PATTERN.test(repo)) {
    throw new Error("pr-comment: GITHUB_REPOSITORY must be an owner/repo slug");
  }
  return repo;
}

/** Read a required commit SHA (40 lowercase hex). */
function requireSha(env, name) {
  const value = requireEnv(env, name);
  if (!SHA_PATTERN.test(value)) {
    throw new Error(
      `pr-comment: ${name} must be 40 lowercase hex characters (a commit SHA)`,
    );
  }
  return value;
}

/** Read a required GitHub job result. */
function requireJobResult(env, name) {
  const value = requireEnv(env, name);
  if (!JOB_RESULTS.has(value)) {
    throw new Error(
      `pr-comment: ${name} must be one of success, failure, cancelled, skipped`,
    );
  }
  return value;
}

/**
 * Validate the mode's environment and return it (naming, never echoing,
 * an invalid variable).
 */
function readEnv(env, mode) {
  const number = requirePrNumber(env);
  const repo = requireRepo(env);
  const token = requireEnv(env, "GITHUB_TOKEN");
  const server = requireEnv(env, "GITHUB_SERVER_URL");
  if (server !== GITHUB_SERVER) {
    throw new Error(`pr-comment: GITHUB_SERVER_URL must be ${GITHUB_SERVER}`);
  }
  const runId = requireEnv(env, "GITHUB_RUN_ID");
  if (!RUN_ID_PATTERN.test(runId)) {
    throw new Error("pr-comment: GITHUB_RUN_ID must be digits only");
  }
  const config = { number, repo, token, runId };
  if (mode !== "closed") {
    config.headSha = requireSha(env, "HEAD_SHA");
  }
  if (mode === "result") {
    config.buildResult = requireJobResult(env, "BUILD_RESULT");
    config.deployResult = requireJobResult(env, "DEPLOY_RESULT");
    config.previewUrl =
      typeof env?.DEPLOYED_URL === "string" ? env.DEPLOYED_URL : "";
    config.exportArtifactUrl =
      typeof env?.EXPORT_ARTIFACT_URL === "string"
        ? env.EXPORT_ARTIFACT_URL
        : "";
  }
  if (mode === "closed") {
    config.removeResult = requireJobResult(env, "REMOVE_RESULT");
  }
  return config;
}

/**
 * Init for GitHub API calls: bearer token header (never printed), JSON
 * accept header, and a timeout. `extra` may add the method and body of a
 * write.
 */
function apiInit(token, extra = {}) {
  return {
    ...extra,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      ...(extra.headers ?? {}),
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  };
}

/**
 * Read one PR from the GitHub API through the injected fetch.
 *
 * An unreadable answer (transport error, non-200, non-JSON, no state)
 * throws: a run that cannot prove its PR state must not write the comment.
 */
async function fetchPullRequest(repo, token, number, fetchFn) {
  const url = `${API}/repos/${repo}/pulls/${number}`;
  let response;
  try {
    response = await fetchFn(url, apiInit(token));
  } catch (error) {
    throw new Error(
      `pr-comment: could not verify pull request #${number} state: ${messageOf(error)}`,
    );
  }
  if (response?.status !== 200) {
    throw new Error(
      `pr-comment: could not verify pull request #${number} state: GitHub API returned ${response?.status ?? "no response"}`,
    );
  }
  let parsed;
  try {
    parsed = JSON.parse(await response.text());
  } catch {
    throw new Error(
      `pr-comment: could not verify pull request #${number} state: unreadable GitHub API answer`,
    );
  }
  if (typeof parsed?.state !== "string" || parsed.state === "") {
    throw new Error(
      `pr-comment: could not verify pull request #${number} state: unreadable GitHub API answer`,
    );
  }
  return parsed;
}

/**
 * Find the sticky comment: the bot comment whose body starts with MARKER,
 * with the lowest id, across every page of the PR's comments.
 *
 * A comment by anyone else carrying the marker is ignored: it is never
 * edited and its state is never read. An unreadable list answer throws.
 *
 * @param {string} repo
 * @param {string} token
 * @param {string} number
 * @param {Function} fetchFn
 * @returns {Promise<{ id: number, body: string } | undefined>}
 */
async function findStickyComment(repo, token, number, fetchFn) {
  let best;
  for (let page = 1; ; page += 1) {
    const url = `${API}/repos/${repo}/issues/${number}/comments?per_page=100&page=${page}`;
    let response;
    try {
      response = await fetchFn(url, apiInit(token));
    } catch (error) {
      throw new Error(
        `pr-comment: could not list the pull request comments: ${messageOf(error)}`,
      );
    }
    if (response?.status !== 200) {
      throw new Error(
        `pr-comment: could not list the pull request comments: GitHub API returned ${response?.status ?? "no response"}`,
      );
    }
    let items;
    try {
      items = JSON.parse(await response.text());
    } catch {
      throw new Error(
        "pr-comment: could not list the pull request comments: unreadable GitHub API answer",
      );
    }
    if (!Array.isArray(items)) {
      throw new Error(
        "pr-comment: could not list the pull request comments: GitHub API answer is not an array",
      );
    }
    for (const item of items) {
      if (item?.user?.login !== BOT_LOGIN || item?.user?.type !== BOT_TYPE) {
        continue;
      }
      if (typeof item.body !== "string" || !item.body.startsWith(MARKER)) {
        continue;
      }
      if (!Number.isInteger(item.id) || item.id <= 0) {
        continue;
      }
      if (best === undefined || item.id < best.id) {
        best = { id: item.id, body: item.body };
      }
    }
    if (items.length < 100) {
      return best;
    }
  }
}

/**
 * Parse the state line at the end of a comment body, strictly.
 *
 * Only the last non-empty line is read. Its payload must be `null` or a
 * JSON object with exactly `url` and `commit`: the url must pass
 * validatePreviewUrl and the commit must be 40 lowercase hex. Anything else
 * (a tampered line, invalid JSON, a foreign host, a short SHA) is no state.
 *
 * @param {string} body
 * @returns {{ url: string, commit: string } | null}
 */
export function parseState(body) {
  if (typeof body !== "string") {
    return null;
  }
  const lines = body.split("\n").map((line) => line.trim());
  const last = [...lines].reverse().find((line) => line !== "") ?? "";
  if (!last.startsWith(STATE_PREFIX) || !last.endsWith(STATE_SUFFIX)) {
    return null;
  }
  const raw = last.slice(
    STATE_PREFIX.length,
    last.length - STATE_SUFFIX.length,
  );
  if (raw === "null") {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const keys = Object.keys(parsed).sort();
  if (keys.length !== 2 || keys[0] !== "commit" || keys[1] !== "url") {
    return null;
  }
  if (typeof parsed.commit !== "string" || !SHA_PATTERN.test(parsed.commit)) {
    return null;
  }
  if (typeof parsed.url !== "string" || parsed.url === "") {
    return null;
  }
  let url;
  try {
    url = validatePreviewUrl(parsed.url);
  } catch {
    return null;
  }
  return { url, commit: parsed.commit };
}

/**
 * The state line that ends every comment body.
 *
 * @param {{ url: string, commit: string } | null} state
 * @returns {string}
 */
export function stateLine(state) {
  if (state === null || state === undefined) {
    return `${STATE_PREFIX}null${STATE_SUFFIX}`;
  }
  return `${STATE_PREFIX}${JSON.stringify({ url: state.url, commit: state.commit })}${STATE_SUFFIX}`;
}

/**
 * Replace only the state line ending a comment body: every other line is
 * kept byte-for-byte. Returns null when the body has no state line.
 *
 * @param {string} body
 * @param {{ url: string, commit: string }} state
 * @returns {string | null}
 */
function replaceStateLine(body, state) {
  const lines = body.split("\n");
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index].trim();
    if (line === "") {
      continue;
    }
    if (!line.startsWith(STATE_PREFIX) || !line.endsWith(STATE_SUFFIX)) {
      return null;
    }
    lines[index] = stateLine(state);
    return lines.join("\n");
  }
  return null;
}

/** Escape a literal string for use inside a RegExp. */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The export artifact URL, only when it is this repo's own artifact link
 * (any other repo, a query string or a non-artifact URL is omitted).
 *
 * @param {string} repo
 * @param {string} raw
 * @returns {string}
 */
function exportArtifactUrl(repo, raw) {
  if (typeof raw !== "string" || raw === "") {
    return "";
  }
  const pattern = new RegExp(
    `^https://github\\.com/${escapeRegExp(repo)}/actions/runs/\\d+/artifacts/\\d+$`,
  );
  return pattern.test(raw) ? raw : "";
}

/**
 * Find the CI test-report artifact for a commit, or null.
 *
 * Reads the runs for the SHA, keeps the ci.yml ones for that SHA newest
 * first, and returns the highest attempt named `test-report-<40 hex>-<attempt>`
 * (unexpired) of the first run that has one. Any error, or no match, is
 * null: this lookup never fails the comment job.
 *
 * @param {string} repo
 * @param {string} token
 * @param {string} sha
 * @param {Function} fetchFn
 * @returns {Promise<{ name: string, url: string } | null>}
 */
export async function findTestReport(repo, token, sha, fetchFn) {
  try {
    const runsResponse = await fetchFn(
      `${API}/repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`,
      apiInit(token),
    );
    if (runsResponse?.status !== 200) {
      return null;
    }
    const listed = JSON.parse(await runsResponse.text())?.workflow_runs;
    if (!Array.isArray(listed)) {
      return null;
    }
    const runs = listed
      .filter(
        (run) =>
          run?.path === CI_WORKFLOW &&
          run?.head_sha === sha &&
          Number.isInteger(run?.id) &&
          run.id > 0,
      )
      .sort((a, b) => b.id - a.id);
    // ci.yml names the report with github.sha, which on pull_request is the
    // merge commit, not the PR head these runs are filtered by: accept any
    // full SHA inside a run that is already this head's ci.yml run.
    const namePattern = /^test-report-[0-9a-f]{40}-(\d+)$/;
    for (const run of runs) {
      const artifactsResponse = await fetchFn(
        `${API}/repos/${repo}/actions/runs/${run.id}/artifacts?per_page=100`,
        apiInit(token),
      );
      if (artifactsResponse?.status !== 200) {
        return null;
      }
      const artifacts = JSON.parse(await artifactsResponse.text())?.artifacts;
      if (!Array.isArray(artifacts)) {
        return null;
      }
      let best;
      for (const artifact of artifacts) {
        if (artifact?.expired !== false) {
          continue;
        }
        const name = typeof artifact?.name === "string" ? artifact.name : "";
        const match = namePattern.exec(name);
        if (match === null) {
          continue;
        }
        if (!Number.isInteger(artifact?.id) || artifact.id <= 0) {
          continue;
        }
        const attempt = Number(match[1]);
        if (best === undefined || attempt > best.attempt) {
          best = { attempt, name, id: artifact.id };
        }
      }
      if (best !== undefined) {
        return {
          name: best.name,
          url: `${GITHUB_SERVER}/${repo}/actions/runs/${run.id}/artifacts/${best.id}`,
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Read the commit a preview really serves from its live-commit.json, or null.
 *
 * The answer must be an uncached 200 whose JSON names a 40-hex commit; a
 * redirect is not followed, and any error (transport, status, unreadable
 * body, bad commit) is null. The URL was already validated by
 * validatePreviewUrl. This never throws: an unreadable preview must not fail
 * the comment job.
 *
 * @param {string} url
 * @param {Function} fetchFn
 * @returns {Promise<string | null>}
 */
export async function readServedCommit(url, fetchFn) {
  try {
    const response = await fetchFn(`${url}/live-commit.json`, {
      headers: { "Cache-Control": "no-store" },
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (response?.status !== 200) {
      return null;
    }
    const parsed = JSON.parse(await response.text());
    const commit = parsed?.commit;
    return typeof commit === "string" && SHA_PATTERN.test(commit)
      ? commit
      : null;
  } catch {
    return null;
  }
}

/**
 * The "older preview" sentence: it is never presented as current.
 *
 * `servedCommit` is the observed live commit, null when it could not be
 * read, or undefined when it was not read. An observed head is still not
 * called current: this run did not deploy it.
 */
function olderPreviewSentence(state, headSha, servedCommit) {
  if (servedCommit === null) {
    return `The preview at ${state.url} could not be read when this comment was written; it is not this pull request's head.`;
  }
  const commit = servedCommit ?? state.commit;
  if (servedCommit !== undefined && commit === headSha) {
    return `The preview at ${state.url} serves \`${commit}\`, this head, but this run did not confirm it.`;
  }
  return `The preview at ${state.url} still serves the older commit \`${commit}\`; it is not this pull request's head.`;
}

/**
 * Render the sticky comment body (pure).
 *
 * `state` is the preview the body may name: for current, the state just
 * proved live; for updating and stale, the last live one (or null); for
 * removed, null; for remove-failed, the last live one. The last line is
 * always the state line for the new state. Fixed English text only: no PR
 * title, branch name or body ever reaches this body.
 *
 * `servedCommit` is what live-commit.json answered for state.url (null when
 * unreadable, undefined when not read): a read commit is both named and
 * recorded. `cancelled` marks a stale headline whose stage was cancelled or
 * timed out rather than failed.
 *
 * @param {{
 *   status: "updating" | "current" | "stale" | "removed" | "remove-failed",
 *   prNumber: string | number,
 *   headSha?: string,
 *   state?: { url: string, commit: string } | null,
 *   servedCommit?: string | null,
 *   failedStage?: "export" | "deploy",
 *   cancelled?: boolean,
 *   runUrl: string,
 *   exportArtifactUrl?: string,
 *   testReport?: { name: string, url: string } | null,
 * }} input
 * @returns {string}
 */
export function renderComment({
  status,
  prNumber,
  headSha,
  state = null,
  servedCommit,
  failedStage,
  cancelled = false,
  runUrl,
  exportArtifactUrl = "",
  testReport = null,
}) {
  const lines = [MARKER, "", `### Web preview for #${prNumber}`, ""];
  if (status === "current") {
    if (state === null || state === undefined) {
      throw new Error("pr-comment: current needs the state just proved live");
    }
    lines.push(
      `**Current.** The preview serves commit \`${headSha}\`.`,
      `Preview: ${state.url}`,
    );
  } else if (status === "updating") {
    lines.push(`**Updating to \`${headSha}\`.**`);
    lines.push(
      state === null || state === undefined
        ? "No preview is recorded for this pull request; a deploy this comment did not record may still be online."
        : olderPreviewSentence(state, headSha, servedCommit),
    );
  } else if (status === "stale") {
    if (failedStage !== "export" && failedStage !== "deploy") {
      throw new Error(
        `pr-comment: unknown failed stage ${JSON.stringify(failedStage)}`,
      );
    }
    lines.push(
      cancelled
        ? `**Stale.** The ${failedStage} for commit \`${headSha}\` was cancelled or timed out.`
        : `**Stale.** The ${failedStage} for commit \`${headSha}\` failed.`,
    );
    lines.push(
      state === null || state === undefined
        ? "No preview is recorded for this pull request; a deploy this comment did not record may still be online."
        : olderPreviewSentence(state, headSha, servedCommit),
    );
  } else if (status === "removed") {
    lines.push(
      `**Removed.** The pull request is closed and preview pr-${prNumber} was deleted.`,
    );
  } else if (status === "remove-failed") {
    if (state === null || state === undefined) {
      lines.push(
        `**Removal failed.** The pull request is closed; preview pr-${prNumber} may still be online and is not current.`,
      );
    } else if (servedCommit === null) {
      lines.push(
        `**Removal failed.** The pull request is closed; the preview at ${state.url} could not be read and may still be online; it is not current.`,
      );
    } else {
      lines.push(
        `**Removal failed.** The pull request is closed; the preview at ${state.url} may still serve \`${servedCommit ?? state.commit}\` and is not current.`,
      );
    }
  } else {
    throw new Error(`pr-comment: unknown status ${JSON.stringify(status)}`);
  }
  lines.push("");
  lines.push(`- Workflow run: ${runUrl}`);
  if (status !== "removed" && status !== "remove-failed") {
    lines.push(
      exportArtifactUrl === ""
        ? "- Web export artifact: none for this run"
        : `- Web export artifact: ${exportArtifactUrl}`,
    );
    lines.push(
      testReport === null || testReport === undefined
        ? `- Test report: not found for commit \`${headSha}\` when this comment was written (the CI E2E job may still be running)`
        : `- Test report: [${testReport.name}](${testReport.url})`,
    );
  }
  lines.push("");
  lines.push("Known limitations:");
  lines.push("- Public, non-production preview of the static web export.");
  lines.push(
    "- This comment is edited in place on every push; it describes only the commit named above.",
  );
  lines.push(
    "- A push to a pull request with a merge conflict starts no workflow, so this comment can name an older commit until the conflict is resolved.",
  );
  lines.push(
    "- The web export artifact expires after 1 day and the test report after 7 days.",
  );
  lines.push(
    "- The test report is looked up when this comment is written; a CI run that finishes later is not linked here.",
  );
  lines.push("");
  // An observed commit is the state now: the shown and recorded state agree.
  const recordedState =
    state !== null && state !== undefined && typeof servedCommit === "string"
      ? { url: state.url, commit: servedCommit }
      : state;
  lines.push(stateLine(recordedState ?? null));
  return lines.join("\n");
}

/**
 * Write the comment: POST a new one, or PATCH the sticky one.
 *
 * Expects 201 for a create and 200 for an update; anything else throws
 * naming the status. The token travels only in the bearer header.
 *
 * @param {string} repo
 * @param {string} token
 * @param {string} number
 * @param {{ id: number } | undefined} existing
 * @param {string} body
 * @param {string} status
 * @param {Function} fetchFn
 * @returns {Promise<number | undefined>} the comment id
 */
async function writeComment(
  repo,
  token,
  number,
  existing,
  body,
  status,
  fetchFn,
) {
  const updating = existing !== undefined;
  const url = updating
    ? `${API}/repos/${repo}/issues/comments/${existing.id}`
    : `${API}/repos/${repo}/issues/${number}/comments`;
  const expected = updating ? 200 : 201;
  let response;
  try {
    response = await fetchFn(
      url,
      apiInit(token, {
        method: updating ? "PATCH" : "POST",
        body: JSON.stringify({ body }),
        headers: { "Content-Type": "application/json" },
      }),
    );
  } catch (error) {
    throw new Error(
      `pr-comment: could not ${updating ? "update" : "create"} the comment: ${messageOf(error)}`,
    );
  }
  if (response?.status !== expected) {
    throw new Error(
      `pr-comment: could not ${updating ? "update" : "create"} the comment: GitHub API returned ${response?.status ?? "no response"}, expected ${expected}`,
    );
  }
  let id;
  try {
    id = JSON.parse(await response.text())?.id;
  } catch {
    id = undefined;
  }
  if (!Number.isInteger(id) || id <= 0) {
    id = updating ? existing.id : undefined;
  }
  process.stdout.write(
    `pr-comment: ${updating ? "updated" : "created"} comment ${id ?? "unknown"} (${status})\n`,
  );
  return id;
}

/**
 * CLI entry: `pending`, `result` or `closed` (env-driven).
 *
 * Each run re-reads the PR and returns without writing when it is obsolete
 * (PR closed or head moved for pending/result; PR not closed for closed) or
 * when the build or remove was skipped. A cancelled build, deploy or remove
 * is written as stale or removal-failed: GitHub reports a timeout as
 * cancelled. A successful obsolete result run records its deployed preview in
 * the sticky comment's state line only. Otherwise it finds the sticky
 * comment, renders the new body and creates or edits that one comment.
 *
 * @param {string[]} [argv]
 * @param {Record<string, string | undefined>} [env]
 * @param {{ fetch?: Function }} [deps]
 * @returns {Promise<{ written: boolean, status?: string, id?: number }>}
 */
export async function main(argv = [], env = process.env, deps = {}) {
  const fetchFn = deps?.fetch ?? globalThis.fetch;
  const [mode] = argv;
  if (mode !== "pending" && mode !== "result" && mode !== "closed") {
    throw new Error(
      "pr-comment: usage: pr-comment.mjs pending | result | closed",
    );
  }
  const config = readEnv(env, mode);
  const pr = await fetchPullRequest(
    config.repo,
    config.token,
    config.number,
    fetchFn,
  );

  const prState = typeof pr.state === "string" ? pr.state : "unknown";
  const headSha =
    typeof pr.head?.sha === "string" ? pr.head.sha : "an unknown head";
  const obsolete = () => {
    process.stdout.write(
      `pr-comment: obsolete run (pull request #${config.number} is ${prState} at ${headSha}); leaving the comment to the newer run\n`,
    );
    return { written: false };
  };

  /**
   * A successful result run that is obsolete still deployed: record its URL
   * and commit in the sticky comment's state line only, so the next pending
   * run can observe which commit the preview really serves. Null when there
   * is nothing to record (not a successful result, no valid URL, no comment).
   */
  const recordDeployedStateOnly = async () => {
    if (
      mode !== "result" ||
      config.buildResult !== "success" ||
      config.deployResult !== "success"
    ) {
      return null;
    }
    let served;
    try {
      served = validatePreviewUrl(config.previewUrl);
    } catch {
      return null;
    }
    const existing = await findStickyComment(
      config.repo,
      config.token,
      config.number,
      fetchFn,
    );
    if (existing === undefined) {
      return null;
    }
    const body = replaceStateLine(existing.body, {
      url: served,
      commit: config.headSha,
    });
    if (body === null) {
      return null;
    }
    const id = await writeComment(
      config.repo,
      config.token,
      config.number,
      existing,
      body,
      "state-only",
      fetchFn,
    );
    process.stdout.write(
      "pr-comment: obsolete run; recorded the deployed preview in the state line only\n",
    );
    return { written: true, status: "state-only", id };
  };

  if (mode === "closed") {
    if (pr.state !== "closed") {
      return obsolete();
    }
  } else if (pr.state !== "open") {
    // A closed PR's comment belongs to comment-closed; record nothing.
    return obsolete();
  } else if (pr.head?.sha !== config.headSha) {
    const recorded = await recordDeployedStateOnly();
    return recorded ?? obsolete();
  }

  const unchanged = () => {
    process.stdout.write(
      "pr-comment: run cancelled or skipped; comment unchanged\n",
    );
    return { written: false };
  };
  if (mode === "result" && config.buildResult === "skipped") {
    return unchanged();
  }
  if (mode === "closed" && config.removeResult === "skipped") {
    return unchanged();
  }

  const existing = await findStickyComment(
    config.repo,
    config.token,
    config.number,
    fetchFn,
  );
  const oldState = existing === undefined ? null : parseState(existing.body);

  let status;
  let shownState = oldState;
  let failedStage;
  let cancelled = false;
  if (mode === "pending") {
    status = "updating";
  } else if (mode === "result") {
    if (config.buildResult === "cancelled") {
      // GitHub reports a manual cancel and a timeout-minutes expiry alike.
      status = "stale";
      failedStage = "export";
      cancelled = true;
    } else if (config.buildResult !== "success") {
      status = "stale";
      failedStage = "export";
    } else if (config.deployResult === "cancelled") {
      status = "stale";
      failedStage = "deploy";
      cancelled = true;
    } else if (config.deployResult === "success") {
      let served = "";
      try {
        served = validatePreviewUrl(config.previewUrl);
      } catch {
        served = "";
      }
      if (served === "") {
        // A green deploy that names no valid URL is not a live preview.
        status = "stale";
        failedStage = "deploy";
      } else {
        status = "current";
        shownState = { url: served, commit: config.headSha };
      }
    } else {
      status = "stale";
      failedStage = "deploy";
    }
  } else if (config.removeResult === "success") {
    status = "removed";
    shownState = null;
  } else {
    // failure or cancelled: a cancelled delete may leave the preview online
    status = "remove-failed";
  }

  // Name what the preview really serves, not what the state line last saw.
  let servedCommit;
  if (
    (status === "updating" ||
      status === "stale" ||
      status === "remove-failed") &&
    shownState !== null
  ) {
    servedCommit = await readServedCommit(shownState.url, fetchFn);
  }

  const testReport =
    mode === "closed"
      ? null
      : await findTestReport(
          config.repo,
          config.token,
          config.headSha,
          fetchFn,
        );
  const body = renderComment({
    status,
    prNumber: config.number,
    headSha: config.headSha,
    state: shownState,
    servedCommit,
    failedStage,
    cancelled,
    runUrl: `${GITHUB_SERVER}/${config.repo}/actions/runs/${config.runId}`,
    exportArtifactUrl:
      mode === "result"
        ? exportArtifactUrl(config.repo, config.exportArtifactUrl)
        : "",
    testReport,
  });
  const id = await writeComment(
    config.repo,
    config.token,
    config.number,
    existing,
    body,
    status,
    fetchFn,
  );
  return { written: true, status, id };
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  try {
    await main(process.argv.slice(2), process.env, {});
  } catch (error) {
    process.stderr.write(`${messageOf(error)}\n`);
    process.exitCode = 1;
  }
}
