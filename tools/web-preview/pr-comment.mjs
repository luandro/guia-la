#!/usr/bin/env node
// Sticky web-preview PR comment (Phase 04, PR 04-3).
//
// One comment per pull request, edited in place (never a second one), derived
// from observed API state rather than from the invoking job's results: every
// `sync` reads the pull request, the newest web-preview run belonging to that
// PR and that run's jobs for the observed attempt (the same attempt the link
// names), so any caller renders the same text for the same observation. A
// late job from an older run or a displaced terminal job cannot overwrite a
// newer state: it observes the same newest run and writes the same text, or
// writes nothing.
//
// Observation (GitHub API; the token travels only in the Authorization
// header):
//   1. GET /repos/{repo}/pulls/{n}
//        -> state (open|closed), head.sha, head.ref and head.repo.full_name;
//           unreadable throws.
//   2. GET /repos/{repo}/actions/workflows/web-preview.yml/runs
//          ?head_sha={sha}&event=pull_request&per_page=100
//        -> only pull_request runs titled `Web preview #<n>` for this PR
//           (web-preview.yml sets that run name: two PRs can share a branch
//           and commit, and GitHub empties pull_requests once a PR closes);
//           highest id wins, unreadable throws, none writes nothing.
//   3. GET /repos/{repo}/actions/runs/{id}/attempts/{n}/jobs?per_page=100
//        when the observed run_attempt is positive, else
//        GET /repos/{repo}/actions/runs/{id}/jobs?filter=latest&per_page=100
//        -> the "Build the web export", "Deploy the PR preview" and "Delete
//           the PR preview" jobs by exact name from that same observed
//           attempt (a job whose run_attempt differs is ignored).
//   4. the deterministic preview URL built from PR_NUMBER and
//      PREVIEW_SUBDOMAIN, passed through validatePreviewUrl.
//   5. GET <url>/live-commit.json -> the commit the preview really serves
//      (uncached, no redirects; unreadable is null, never a guess).
//   6. the CI test report for the head, scoped to this PR's ci.yml run, and
//      this run's export artifact; a lookup error omits the line, it never
//      fails the job.
//
// Status table (deriveStatus, pure; null = write nothing):
//   PR open
//     build missing or skipped                       -> nothing (previews off)
//     build queued or in progress                    -> updating
//     build failed or timed out                      -> stale, export
//     build cancelled                                -> stale, export, cancelled
//     build green, deploy missing/queued/in progress -> updating
//     deploy failed, timed out or skipped            -> stale, deploy
//     deploy cancelled                               -> stale, deploy, cancelled
//     deploy green, preview serves the head          -> current
//     deploy green, preview serves another commit    -> stale, deploy, "the
//        deploy job reported success, but the preview does not serve this
//        head", plus the observed served-commit sentence
//     deploy green, preview unreadable               -> stale, deploy, "the
//        preview could not be read, so this head is not confirmed" (no
//        mismatch is claimed without a served commit)
//   PR closed (merged PRs report closed too)
//     delete succeeded                               -> removed
//     delete failed, cancelled, timed out or skipped -> remove-failed
//     delete missing, queued or in progress          -> removing
//
// Convergence: the rendered body is compared byte for byte with the stored
// one (an identical body writes nothing), and the pull request is re-read
// immediately before the POST/PATCH: when its state, head, branch or head repo
// moved since the observation, nothing is written and the comment is left to
// the next job.
//
// The preview URL and served-commit sentence are derived from deterministic
// configuration and the observed live-commit.json, respectively. The comment
// body contains no hidden state or URL cache.
//
// The body holds fixed English text, validated URLs, SHAs and numbers only:
// never a PR title, body, branch name or env value. The GITHUB_TOKEN is sent
// only as a bearer header to the GitHub API and is never printed.
//
// Usage:
//   node tools/web-preview/pr-comment.mjs sync
//     env: PR_NUMBER, GITHUB_REPOSITORY, GITHUB_TOKEN, GITHUB_SERVER_URL,
//          GITHUB_RUN_ID (logging only), PREVIEW_SUBDOMAIN. Job-result
//          variables and DEPLOYED_URL are not read.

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

/** The workflow whose runs the comment describes. */
const PREVIEW_WORKFLOW = "web-preview.yml";

/** The jobs the status table reads, by their exact names. */
const BUILD_JOB = "Build the web export";
const DEPLOY_JOB = "Deploy the PR preview";
const DELETE_JOB = "Delete the PR preview";

/** The export artifact the deploy job consumes. */
const EXPORT_ARTIFACT = "web-preview-dist";
const EXPORT_ARTIFACT_PATTERN = /^web-export-[0-9a-f]{40}-preview(-\d+)?$/;

const SHA_PATTERN = /^[0-9a-f]{40}$/;
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const PR_NUMBER_PATTERN = /^[1-9]\d{0,9}$/;
const RUN_ID_PATTERN = /^\d+$/;
const PREVIEW_SUBDOMAIN_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** Timeout for every GitHub API and preview call, in ms. */
const FETCH_TIMEOUT_MS = 10_000;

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

/** Validate the environment, naming but never echoing an invalid variable. */
function readEnv(env) {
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
  const subdomain = requireEnv(env, "PREVIEW_SUBDOMAIN");
  if (!PREVIEW_SUBDOMAIN_PATTERN.test(subdomain)) {
    throw new Error(
      "pr-comment: PREVIEW_SUBDOMAIN must be a valid workers.dev subdomain",
    );
  }
  const previewUrl = validatePreviewUrl(
    `https://pr-${number}-guia-la-preview.${subdomain}.workers.dev`,
  );
  return { number, repo, token, runId, previewUrl };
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
 * An unreadable answer (transport error, non-200, non-JSON, a state that is
 * neither open nor closed, a head that is not a commit SHA, or missing head
 * branch/repository strings) throws: a run that cannot prove its PR state
 * must not write the comment.
 *
 * @returns {Promise<{ state: "open" | "closed", headSha: string, headRef: string, headRepoFullName: string }>}
 */
async function fetchPullRequest(repo, token, number, fetchFn) {
  const unreadable = `pr-comment: could not verify pull request #${number} state: unreadable GitHub API answer`;
  let response;
  try {
    response = await fetchFn(
      `${API}/repos/${repo}/pulls/${number}`,
      apiInit(token),
    );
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
    throw new Error(unreadable);
  }
  const state = parsed?.state;
  if (state !== "open" && state !== "closed") {
    throw new Error(unreadable);
  }
  const headSha = parsed?.head?.sha;
  if (typeof headSha !== "string" || !SHA_PATTERN.test(headSha)) {
    throw new Error(unreadable);
  }
  const headRef = parsed?.head?.ref;
  const headRepoFullName = parsed?.head?.repo?.full_name;
  if (
    typeof headRef !== "string" ||
    headRef === "" ||
    typeof headRepoFullName !== "string" ||
    headRepoFullName === ""
  ) {
    throw new Error(unreadable);
  }
  return { state, headSha, headRef, headRepoFullName };
}

/**
 * Whether a workflow run belongs to this pull request: it must be a
 * pull_request event and either name the PR in pull_requests or, only when
 * that array is empty, match the PR's head branch and head repository.
 */
function runBelongsToPullRequest(run, number, headRef, headRepoFullName) {
  if (run?.event !== "pull_request") {
    return false;
  }
  const pullRequests = run?.pull_requests;
  if (Array.isArray(pullRequests) && pullRequests.length > 0) {
    return pullRequests.some(
      (pullRequest) => pullRequest?.number === Number(number),
    );
  }
  return (
    Array.isArray(pullRequests) &&
    pullRequests.length === 0 &&
    run?.head_branch === headRef &&
    run?.head_repository?.full_name === headRepoFullName
  );
}

/**
 * The run name web-preview.yml sets for a PR's preview run.
 *
 * Two PRs can share a branch and commit, and GitHub empties pull_requests
 * once a PR closes, so neither can identify the run.
 */
function previewRunTitle(number) {
  return `Web preview #${number}`;
}

/**
 * Find the newest web-preview run for this PR's head, or null when there is none.
 *
 * Keep only pull_request runs for this head whose display_title is exactly
 * `Web preview #<n>`. The highest id wins; its jobs come from its observed
 * attempt. An unreadable answer throws.
 *
 * @returns {Promise<{ id: number, runAttempt?: number } | null>}
 */
async function fetchNewestPreviewRun(repo, token, number, sha, fetchFn) {
  const unreadable = `pr-comment: could not list the web preview runs for ${sha}: unreadable GitHub API answer`;
  const url = `${API}/repos/${repo}/actions/workflows/${PREVIEW_WORKFLOW}/runs?head_sha=${sha}&event=pull_request&per_page=100`;
  let response;
  try {
    response = await fetchFn(url, apiInit(token));
  } catch (error) {
    throw new Error(
      `pr-comment: could not list the web preview runs for ${sha}: ${messageOf(error)}`,
    );
  }
  if (response?.status !== 200) {
    throw new Error(
      `pr-comment: could not list the web preview runs for ${sha}: GitHub API returned ${response?.status ?? "no response"}`,
    );
  }
  let listed;
  try {
    listed = JSON.parse(await response.text())?.workflow_runs;
  } catch {
    throw new Error(unreadable);
  }
  if (!Array.isArray(listed)) {
    throw new Error(unreadable);
  }
  let best;
  for (const run of listed) {
    if (
      run?.event !== "pull_request" ||
      run?.head_sha !== sha ||
      run?.display_title !== previewRunTitle(number) ||
      !Number.isInteger(run?.id) ||
      run.id <= 0
    ) {
      continue;
    }

    if (best === undefined || run.id > best.id) {
      best = {
        id: run.id,
        runAttempt:
          Number.isInteger(run.run_attempt) && run.run_attempt > 0
            ? run.run_attempt
            : undefined,
      };
    }
  }
  return best ?? null;
}

/**
 * Read the observed attempt's jobs as the three the status table needs.
 *
 * When the runs list gave a positive run_attempt `runAttempt`, read that
 * attempt's jobs from /attempts/{n}/jobs and ignore any job whose run_attempt
 * is present and differs from it; fall back to filter=latest only when the
 * attempt is unknown. Each entry is `{ status, conclusion }`; a missing job
 * is undefined. An unreadable answer throws: a run that cannot see the jobs
 * cannot say what state the comment describes.
 */
async function fetchRunJobs(repo, token, runId, runAttempt, fetchFn) {
  const unreadable = `pr-comment: could not read the jobs of run ${runId}: unreadable GitHub API answer`;
  const attempt =
    Number.isInteger(runAttempt) && runAttempt > 0 ? runAttempt : undefined;
  const url =
    attempt === undefined
      ? `${API}/repos/${repo}/actions/runs/${runId}/jobs?filter=latest&per_page=100`
      : `${API}/repos/${repo}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100`;
  let response;
  try {
    response = await fetchFn(url, apiInit(token));
  } catch (error) {
    throw new Error(
      `pr-comment: could not read the jobs of run ${runId}: ${messageOf(error)}`,
    );
  }
  if (response?.status !== 200) {
    throw new Error(
      `pr-comment: could not read the jobs of run ${runId}: GitHub API returned ${response?.status ?? "no response"}`,
    );
  }
  let jobs;
  try {
    jobs = JSON.parse(await response.text())?.jobs;
  } catch {
    throw new Error(unreadable);
  }
  if (!Array.isArray(jobs)) {
    throw new Error(unreadable);
  }
  const found = {};
  for (const job of jobs) {
    const name = job?.name;
    if (name !== BUILD_JOB && name !== DEPLOY_JOB && name !== DELETE_JOB) {
      continue;
    }
    if (
      attempt !== undefined &&
      job?.run_attempt !== undefined &&
      job?.run_attempt !== null &&
      job?.run_attempt !== attempt
    ) {
      continue;
    }
    found[name] = {
      status: typeof job.status === "string" ? job.status : "",
      conclusion: typeof job.conclusion === "string" ? job.conclusion : null,
    };
  }
  return {
    build: found[BUILD_JOB],
    deploy: found[DEPLOY_JOB],
    remove: found[DELETE_JOB],
  };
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
 * Find this run's export artifact link, or "".
 *
 * Keeps the unexpired artifacts named `web-preview-dist` (the build job's
 * upload) or `web-export-<40 hex>-preview[-<n>]`, and returns the link of the
 * highest id. Any error, or no match, is "": this lookup never fails the
 * comment job.
 *
 * @param {string} repo
 * @param {string} token
 * @param {number} runId
 * @param {Function} fetchFn
 * @returns {Promise<string>}
 */
async function findExportArtifact(repo, token, runId, fetchFn) {
  try {
    const response = await fetchFn(
      `${API}/repos/${repo}/actions/runs/${runId}/artifacts?per_page=100`,
      apiInit(token),
    );
    if (response?.status !== 200) {
      return "";
    }
    const artifacts = JSON.parse(await response.text())?.artifacts;
    if (!Array.isArray(artifacts)) {
      return "";
    }
    let best;
    for (const artifact of artifacts) {
      if (artifact?.expired !== false) {
        continue;
      }
      const name = typeof artifact?.name === "string" ? artifact.name : "";
      if (name !== EXPORT_ARTIFACT && !EXPORT_ARTIFACT_PATTERN.test(name)) {
        continue;
      }
      if (!Number.isInteger(artifact?.id) || artifact.id <= 0) {
        continue;
      }
      if (best === undefined || artifact.id > best) {
        best = artifact.id;
      }
    }
    if (best === undefined) {
      return "";
    }
    return exportArtifactUrl(
      repo,
      `${GITHUB_SERVER}/${repo}/actions/runs/${runId}/artifacts/${best}`,
    );
  } catch {
    return "";
  }
}

/**
 * Find the CI test-report artifact for a commit and PR, or null.
 *
 * Reads the runs for the SHA, keeps the ci.yml pull_request runs for that SHA
 * belonging to this PR (the pull_requests/head-branch rule, unlike the
 * preview runs which match `display_title`) newest first, and returns the
 * highest attempt named
 * `test-report-<40 hex>-<attempt>` (unexpired) of the first run that has one.
 * Any error, or no match, is null: this lookup never fails the comment job.
 *
 * @param {string} repo
 * @param {string} token
 * @param {string} sha
 * @param {Function} fetchFn
 * @param {{ number: string | number, headRef: string, headRepoFullName: string }} pr
 * @returns {Promise<{ name: string, url: string } | null>}
 */
export async function findTestReport(repo, token, sha, fetchFn, pr) {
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
          run.id > 0 &&
          runBelongsToPullRequest(
            run,
            pr?.number,
            pr?.headRef,
            pr?.headRepoFullName,
          ),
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
 * A job's outcome for the status table (pure).
 *
 * queued and in_progress are "running"; a completed job is judged by its
 * conclusion, and an unknown conclusion counts as running: the comment never
 * claims a terminal state a job did not report.
 *
 * @param {{ status?: string, conclusion?: string | null } | undefined} job
 * @returns {"missing" | "running" | "success" | "failure" | "cancelled" | "timed_out" | "skipped"}
 */
function jobOutcome(job) {
  if (job === undefined || job === null) {
    return "missing";
  }
  if (job.status !== "completed") {
    return "running";
  }
  switch (job.conclusion) {
    case "success":
      return "success";
    case "failure":
      return "failure";
    case "cancelled":
      return "cancelled";
    case "timed_out":
      return "timed_out";
    case "skipped":
      return "skipped";
    default:
      return "running";
  }
}

/**
 * Derive the comment status from observed state (pure).
 *
 * `jobs` holds the observed run's jobs by role ({ build, deploy, remove }),
 * `servedCommit` is what the preview answers for the head of the PR (null
 * when it could not be read, undefined when no preview URL is known). The
 * result is null when the comment has nothing to say (the build job did not
 * run: previews are off), and every other value is a function of the
 * observation alone, so any job that observes the same state derives the
 * same status.
 *
 * @param {{
 *   prState?: string,
 *   headSha?: string,
 *   jobs?: {
 *     build?: { status?: string, conclusion?: string | null },
 *     deploy?: { status?: string, conclusion?: string | null },
 *     remove?: { status?: string, conclusion?: string | null },
 *   },
 *   servedCommit?: string | null,
 * }} observed
 * @returns {{
 *   status: "updating" | "current" | "stale" | "removing" | "removed" | "remove-failed",
 *   failedStage?: "export" | "deploy",
 *   cancelled?: boolean,
 *   deployReportedSuccess?: boolean,
 * } | null}
 */
export function deriveStatus(observed = {}) {
  const { prState, headSha, jobs = {}, servedCommit } = observed;
  if (prState === "closed") {
    // Merged PRs report "closed" too: the delete job decides, never the build.
    switch (jobOutcome(jobs.remove)) {
      case "success":
        return { status: "removed" };
      case "missing":
      case "running":
        return { status: "removing" };
      default:
        // failed, cancelled, timed out or skipped: nothing proved a delete.
        return { status: "remove-failed" };
    }
  }
  switch (jobOutcome(jobs.build)) {
    case "missing":
    case "skipped":
      return null;
    case "running":
      return { status: "updating" };
    case "failure":
    case "timed_out":
      return { status: "stale", failedStage: "export" };
    case "cancelled":
      // GitHub reports a manual cancel and a timeout-minutes expiry alike.
      return { status: "stale", failedStage: "export", cancelled: true };
    default:
      break;
  }
  switch (jobOutcome(jobs.deploy)) {
    case "success":
      return servedCommit === headSha
        ? { status: "current" }
        : {
            status: "stale",
            failedStage: "deploy",
            deployReportedSuccess: true,
          };
    case "failure":
    case "timed_out":
    case "skipped":
      return { status: "stale", failedStage: "deploy" };
    case "cancelled":
      return { status: "stale", failedStage: "deploy", cancelled: true };
    default:
      // Missing, queued or in progress: the deploy has not reported yet.
      return { status: "updating" };
  }
}

/**
 * The one sentence an updating or stale body spends on the preview.
 *
 * It comes from the observed served commit only: a commit that is not this
 * head is said so plainly, an observed head is still not called current (no
 * green deploy of this head was observed), an unreadable preview says so,
 * and no known URL says no preview is recorded. Nothing here may present an
 * older commit as current.
 */
function previewSentence(state, headSha, servedCommit) {
  if (state === null || state === undefined) {
    return "No preview is recorded for this pull request; a deploy this comment did not record may still be online.";
  }
  if (typeof servedCommit !== "string") {
    return `The preview at ${state.url} could not be read when this comment was written, so the commit it serves is unknown.`;
  }
  if (servedCommit === headSha) {
    return `The preview at ${state.url} serves \`${servedCommit}\`, this head, but this run did not confirm it.`;
  }
  return `The preview at ${state.url} serves \`${servedCommit}\`; it is not this pull request's head.`;
}

/**
 * Render the sticky comment body (pure).
 *
 * `state` is the deterministic preview URL this body may name;
 * `servedCommit` is what that URL answered (null when unreadable, undefined
 * when it was not read). Fixed English text only: no PR title, branch name
 * or body ever reaches this body.
 *
 * @param {{
 *   status: "updating" | "current" | "stale" | "removing" | "removed" | "remove-failed",
 *   prNumber: string | number,
 *   headSha?: string,
 *   state?: { url: string, commit?: string | null } | null,
 *   servedCommit?: string | null,
 *   failedStage?: "export" | "deploy",
 *   cancelled?: boolean,
 *   deployReportedSuccess?: boolean,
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
  deployReportedSuccess = false,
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
    lines.push(previewSentence(state, headSha, servedCommit));
  } else if (status === "stale") {
    if (failedStage !== "export" && failedStage !== "deploy") {
      throw new Error(
        `pr-comment: unknown failed stage ${JSON.stringify(failedStage)}`,
      );
    }
    let omitPreviewSentence = false;
    if (cancelled) {
      lines.push(
        `**Stale.** The ${failedStage} for commit \`${headSha}\` was cancelled or timed out.`,
      );
    } else if (deployReportedSuccess) {
      if (typeof servedCommit === "string") {
        lines.push(
          "**Stale.** The deploy job reported success, but the preview does not serve this head.",
        );
      } else if (state === null || state === undefined) {
        omitPreviewSentence = true;
        lines.push(
          "**Stale.** The deploy job reported success, but the preview could not be read, so this head is not confirmed.",
        );
      } else {
        omitPreviewSentence = true;
        lines.push(
          `**Stale.** The deploy job reported success, but the preview at ${state.url} could not be read, so this head is not confirmed.`,
        );
      }
    } else {
      lines.push(
        `**Stale.** The ${failedStage} for commit \`${headSha}\` failed.`,
      );
    }
    if (!omitPreviewSentence) {
      lines.push(previewSentence(state, headSha, servedCommit));
    }
  } else if (status === "removing") {
    lines.push(
      `**Closed.** Deleting preview pr-${prNumber} is in progress or has not run yet.`,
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
    } else if (typeof servedCommit !== "string") {
      lines.push(
        `**Removal failed.** The pull request is closed; the preview at ${state.url} could not be read and may still be online; it is not current.`,
      );
    } else {
      lines.push(
        `**Removal failed.** The pull request is closed; the preview at ${state.url} may still serve \`${servedCommit}\` and is not current.`,
      );
    }
  } else {
    throw new Error(`pr-comment: unknown status ${JSON.stringify(status)}`);
  }
  lines.push("");
  lines.push(`- Workflow run: ${runUrl}`);
  const describesRun =
    status === "updating" || status === "current" || status === "stale";
  if (describesRun) {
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
 * @param {string} callerRunId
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
  callerRunId,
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
    `pr-comment: ${updating ? "updated" : "created"} comment ${id ?? "unknown"} (${status}) [caller run ${callerRunId}]\n`,
  );
  return id;
}

/**
 * CLI entry: `sync` (env-driven), the only command.
 *
 * Observes the PR, the newest web-preview run belonging to it and that run's
 * jobs for the observed attempt, then derives and renders the one correct
 * body. It
 * writes nothing when the PR has no run yet, when the build job did not run,
 * when the body already matches byte for byte, or when the PR changed
 * between the observation and the write (the next job owns it then).
 *
 * @param {string[]} [argv]
 * @param {Record<string, string | undefined>} [env]
 * @param {{ fetch?: Function }} [deps]
 * @returns {Promise<{ written: boolean, status?: string, id?: number }>}
 */
export async function main(argv = [], env = process.env, deps = {}) {
  const fetchFn = deps?.fetch ?? globalThis.fetch;
  const [command, ...extra] = argv;
  if (command !== "sync" || extra.length > 0) {
    throw new Error("pr-comment: usage: pr-comment.mjs sync");
  }
  const config = readEnv(env);

  const pr = await fetchPullRequest(
    config.repo,
    config.token,
    config.number,
    fetchFn,
  );
  const run = await fetchNewestPreviewRun(
    config.repo,
    config.token,
    config.number,
    pr.headSha,
    fetchFn,
  );
  if (run === null) {
    process.stdout.write(
      `pr-comment: no web preview run for ${pr.headSha} yet; comment unchanged\n`,
    );
    return { written: false };
  }

  const existing = await findStickyComment(
    config.repo,
    config.token,
    config.number,
    fetchFn,
  );
  const previewUrl = config.previewUrl;

  const jobs = await fetchRunJobs(
    config.repo,
    config.token,
    run.id,
    run.runAttempt,
    fetchFn,
  );
  const servedCommit = await readServedCommit(previewUrl, fetchFn);
  const derived = deriveStatus({
    prState: pr.state,
    headSha: pr.headSha,
    jobs,
    servedCommit,
  });
  if (derived === null) {
    process.stdout.write(
      `pr-comment: no preview build for ${pr.headSha}; comment unchanged\n`,
    );
    return { written: false };
  }

  const state = { url: previewUrl };
  const describesRun =
    derived.status === "updating" ||
    derived.status === "current" ||
    derived.status === "stale";
  const exportArtifact = describesRun
    ? await findExportArtifact(config.repo, config.token, run.id, fetchFn)
    : "";
  const testReport = describesRun
    ? await findTestReport(config.repo, config.token, pr.headSha, fetchFn, {
        number: config.number,
        headRef: pr.headRef,
        headRepoFullName: pr.headRepoFullName,
      })
    : null;
  const attemptPath =
    run.runAttempt === undefined ? "" : `/attempts/${run.runAttempt}`;
  const body = renderComment({
    status: derived.status,
    prNumber: config.number,
    headSha: pr.headSha,
    state,
    servedCommit,
    failedStage: derived.failedStage,
    cancelled: derived.cancelled,
    deployReportedSuccess: derived.deployReportedSuccess,
    runUrl: `${GITHUB_SERVER}/${config.repo}/actions/runs/${run.id}${attemptPath}`,
    exportArtifactUrl: exportArtifact,
    testReport,
  });

  if (existing !== undefined && existing.body === body) {
    process.stdout.write("pr-comment: comment already up to date\n");
    return { written: false, status: derived.status, id: existing.id };
  }

  // The observation is not a lock: read the PR once more, immediately before
  // the write, and leave a PR that moved (state or head) to the next job.
  const again = await fetchPullRequest(
    config.repo,
    config.token,
    config.number,
    fetchFn,
  );
  if (
    again.state !== pr.state ||
    again.headSha !== pr.headSha ||
    again.headRef !== pr.headRef ||
    again.headRepoFullName !== pr.headRepoFullName
  ) {
    process.stdout.write(
      "pr-comment: pull request changed while writing; leaving the comment to the next job\n",
    );
    return { written: false, status: derived.status };
  }

  const id = await writeComment(
    config.repo,
    config.token,
    config.number,
    existing,
    body,
    derived.status,
    config.runId,
    fetchFn,
  );
  return { written: true, status: derived.status, id };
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
