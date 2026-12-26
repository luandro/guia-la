import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as prComment from "./pr-comment.mjs";
import {
  MARKER,
  findTestReport,
  main,
  readServedCommit,
  renderComment,
} from "./pr-comment.mjs";

/**
 * Sticky web-preview PR comment (Phase 04, PR 04-3).
 *
 * The comment is derived from observed API state: every `sync` reads the pull
 * request, the newest web-preview run for its head and that run's jobs, so any
 * job that runs, in any order, renders the same text for the same state. The
 * tests drive the tool through an in-memory simulator of the GitHub API and
 * one preview host: it holds the PR, the runs and their jobs, the artifacts,
 * the comments and the commit each preview serves, and its writes mutate its
 * own comments. No test touches the network.
 */

// deriveStatus lands with the implementation of `sync`: reading it off the
// namespace keeps this file loadable, so every test below fails on its own
// rather than the whole file failing to import.
interface ObservedJob {
  status: string;
  conclusion: string | null;
}

interface Observed {
  prState?: string;
  headSha?: string;
  jobs?: {
    build?: ObservedJob;
    deploy?: ObservedJob;
    remove?: ObservedJob;
  };
  servedCommit?: string | null;
}

interface Derived {
  status: string;
  failedStage?: string;
  cancelled?: boolean;
  deployReportedSuccess?: boolean;
}

const deriveStatus = (
  prComment as unknown as {
    deriveStatus?: (observed: Observed) => Derived | null;
  }
).deriveStatus as (observed: Observed) => Derived | null;

const SHA = "0123456789abcdef0123456789abcdef01234567";
const OLD_SHA = "fedcba9876543210fedcba9876543210fedcba98";
const OBSERVED_SHA = "1111111111111111111111111111111111111111";
const SUBDOMAIN = "luandro";
const URL = `https://pr-12-guia-la-preview.${SUBDOMAIN}.workers.dev`;
const OLD_URL = `https://pr-11-guia-la-preview.${SUBDOMAIN}.workers.dev`;
const REPO = "owner/guia.la";
const TOKEN = "test-token-value-not-real";
const SECRET = "dummy-secret-value-not-real";
const RUN_ID = "123456789";
const API = "https://api.github.com";
// `URL` above is a fixture string, so parse with the global.
const isApiUrl = (url: string) => new globalThis.URL(url).origin === API;
const PREVIEW_RUN_ID = 200;
const RUN_URL = `https://github.com/${REPO}/actions/runs/${PREVIEW_RUN_ID}/attempts/1`;

const BUILD = "Build the web export";
const DEPLOY = "Deploy the PR preview";
const REMOVE = "Delete the PR preview";

const BASE_ENV: Record<string, string> = {
  PR_NUMBER: "12",
  GITHUB_REPOSITORY: REPO,
  GITHUB_TOKEN: TOKEN,
  GITHUB_SERVER_URL: "https://github.com",
  GITHUB_RUN_ID: RUN_ID,
  PREVIEW_SUBDOMAIN: SUBDOMAIN,
};

/** A preview URL hint, as the deploy job hands it to the comment job. */
const hintEnv = (url = URL): Record<string, string> => ({
  ...BASE_ENV,
  DEPLOYED_URL: url,
});

const job = (
  name: string,
  status: string,
  conclusion: string | null = null,
): SimJob => ({ name, status, conclusion });
const queued = (name: string): SimJob => job(name, "queued");
const running = (name: string): SimJob => job(name, "in_progress");
const green = (name: string): SimJob => job(name, "completed", "success");
const red = (name: string, conclusion = "failure"): SimJob =>
  job(name, "completed", conclusion);

/** A comment's state line, built independently of the implementation. */
interface BrowserState {
  url: string;
  commit: string | null;
}

function stateLineOf(state: BrowserState | null): string {
  return state === null
    ? "<!-- web-preview-state: null -->"
    : `<!-- web-preview-state: ${JSON.stringify(state)} -->`;
}

/** A stored comment body carrying a state line as its last line. */
function storedBody(state: BrowserState | null): string {
  return [
    MARKER,
    "### Web preview for #12",
    "",
    "An older body written by a previous run.",
    "",
    stateLineOf(state),
  ].join("\n");
}

const runLine = (runId = PREVIEW_RUN_ID): string =>
  `- Workflow run: https://github.com/${REPO}/actions/runs/${runId}/attempts/1`;

function expectNoStateLine(body: string): void {
  expect(body).not.toContain("web-preview-state:");
}

interface FakeResponse {
  status: number;
  text: () => Promise<string>;
}

function jsonResponse(status: number, body: unknown): FakeResponse {
  return { status, text: async () => JSON.stringify(body) };
}

function textResponse(status: number, body: string): FakeResponse {
  return { status, text: async () => body };
}

interface FetchInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  redirect?: string;
  signal?: unknown;
}

interface SimCall {
  url: string;
  method: string;
  body: unknown;
  init: FetchInit;
}

interface SimJob {
  name: string;
  status: string;
  conclusion: string | null;
  run_attempt?: number;
}

interface SimRun {
  id: number;
  head_sha: string;
  jobs: SimJob[];
  event?: string;
  pull_requests?: Array<{ number: number }>;
  head_branch?: string;
  head_repository?: { full_name: string } | null;
  display_title?: string | null;
  run_attempt?: unknown;
  attemptJobs?: Record<number, SimJob[]>;
}

interface SimComment {
  id: number;
  body: string;
  user: { login: string; type: string };
}

interface SimArtifact {
  id: number;
  name: string;
  expired: boolean;
}

interface SimCiRun {
  id: number;
  head_sha: string;
  path: string;
  event?: string;
  pull_requests?: Array<{ number: number }>;
  head_branch?: string;
  head_repository?: { full_name: string } | null;
}

interface Sim {
  prNumber: number;
  prState: "open" | "closed";
  headSha: string;
  headRef: string;
  headRepoFullName: string;
  runs: SimRun[];
  ciRuns: SimCiRun[];
  artifacts: Map<number, SimArtifact[]>;
  comments: SimComment[];
  served: Map<string, string>;
  pulls: number;
  onPull?: (count: number) => void;
  respond?: (url: string, init: FetchInit) => FakeResponse | undefined;
}

const botComment = (id: number, body: string): SimComment => ({
  id,
  body,
  user: { login: "github-actions[bot]", type: "Bot" },
});

const personComment = (id: number, body: string): SimComment => ({
  id,
  body,
  user: { login: "someone", type: "User" },
});

/** Parse an API answer body, treating an unparseable body as `{}`. */
function payloadOf(init: FetchInit): { body?: unknown } {
  try {
    return JSON.parse(String(init.body ?? "{}")) as { body?: unknown };
  } catch {
    return {};
  }
}

/**
 * The in-memory GitHub API and preview host: one simulator for every request
 * the tool makes. `respond` runs first and may answer or throw for any URL;
 * writes to a comment mutate `sim.comments`.
 */
function createSim(over: Partial<Sim> = {}) {
  const sim: Sim = {
    prNumber: 12,
    prState: "open",
    headSha: SHA,
    headRef: "feature/shared-head",
    headRepoFullName: REPO,
    runs: [],
    ciRuns: [],
    artifacts: new Map(),
    comments: [],
    served: new Map([[URL, SHA]]),
    pulls: 0,
    ...over,
  };
  const calls: SimCall[] = [];
  let nextId = 500;

  const githubAnswer = (
    u: URL,
    method: string,
    init: FetchInit,
  ): FakeResponse => {
    const segments = u.pathname.split("/").filter((part) => part !== "");
    if (
      segments[0] !== "repos" ||
      segments[1] !== "owner" ||
      segments[2] !== "guia.la"
    ) {
      throw new Error(`unexpected fetch ${method} ${u.href}`);
    }
    const rest = segments.slice(3);
    if (
      rest[0] === "pulls" &&
      rest[1] === String(sim.prNumber) &&
      method === "GET"
    ) {
      sim.pulls += 1;
      sim.onPull?.(sim.pulls);
      return jsonResponse(200, {
        state: sim.prState,
        head: {
          sha: sim.headSha,
          ref: sim.headRef,
          repo: { full_name: sim.headRepoFullName },
        },
      });
    }
    if (
      rest[0] === "issues" &&
      rest[1] === String(sim.prNumber) &&
      rest[2] === "comments"
    ) {
      if (method === "GET") {
        const perPage = Number(u.searchParams.get("per_page") ?? "100");
        const page = Number(u.searchParams.get("page") ?? "1");
        return jsonResponse(
          200,
          sim.comments.slice((page - 1) * perPage, page * perPage),
        );
      }
      if (method === "POST") {
        const written = payloadOf(init);
        const comment: SimComment = {
          id: nextId,
          body: typeof written.body === "string" ? written.body : "",
          user: { login: "github-actions[bot]", type: "Bot" },
        };
        nextId += 1;
        sim.comments.push(comment);
        return jsonResponse(201, { id: comment.id });
      }
    }
    if (rest[0] === "issues" && rest[1] === "comments" && method === "PATCH") {
      const id = Number(rest[2]);
      const comment = sim.comments.find((item) => item.id === id);
      if (comment === undefined) {
        return jsonResponse(404, { message: "Not Found" });
      }
      const written = payloadOf(init);
      comment.body = typeof written.body === "string" ? written.body : "";
      return jsonResponse(200, { id });
    }
    if (
      rest[0] === "actions" &&
      rest[1] === "workflows" &&
      rest[2] === "web-preview.yml" &&
      rest[3] === "runs"
    ) {
      const sha = u.searchParams.get("head_sha") ?? "";
      return jsonResponse(200, {
        workflow_runs: sim.runs
          .filter((run) => run.head_sha === sha)
          .map((run) => ({
            id: run.id,
            head_sha: run.head_sha,
            event: run.event ?? "pull_request",
            pull_requests: run.pull_requests ?? [{ number: sim.prNumber }],
            head_branch: run.head_branch ?? sim.headRef,
            head_repository: run.head_repository ?? {
              full_name: sim.headRepoFullName,
            },
            ...(run.display_title === null
              ? {}
              : {
                  display_title:
                    run.display_title ?? `Web preview #${sim.prNumber}`,
                }),
            run_attempt: run.run_attempt ?? 1,
            path: ".github/workflows/web-preview.yml",
          })),
      });
    }
    if (rest[0] === "actions" && rest[1] === "runs") {
      if (rest.length === 2) {
        const sha = u.searchParams.get("head_sha") ?? "";
        return jsonResponse(200, {
          workflow_runs: sim.ciRuns
            .filter((run) => run.head_sha === sha)
            .map((run) => ({
              event: "pull_request",
              pull_requests: [{ number: sim.prNumber }],
              head_branch: sim.headRef,
              head_repository: { full_name: sim.headRepoFullName },
              ...run,
            })),
        });
      }
      const runId = Number(rest[2]);
      if (
        rest[3] === "jobs" ||
        (rest[3] === "attempts" && rest[5] === "jobs")
      ) {
        const run = sim.runs.find((item) => item.id === runId);
        if (run === undefined) {
          return jsonResponse(404, { message: "Not Found" });
        }
        const attempt =
          rest[3] === "attempts"
            ? Number(rest[4])
            : Number(run.run_attempt ?? 1);
        const jobs = run.attemptJobs?.[attempt] ?? run.jobs;
        return jsonResponse(200, {
          total_count: jobs.length,
          jobs: jobs.map((entry) => ({ ...entry })),
        });
      }
      if (rest[3] === "artifacts") {
        return jsonResponse(200, { artifacts: sim.artifacts.get(runId) ?? [] });
      }
    }
    throw new Error(`unexpected fetch ${method} ${u.href}`);
  };

  const fetchFn = async (url: string, init: FetchInit = {}) => {
    const method = init.method ?? "GET";
    calls.push({
      url,
      method,
      body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
      init,
    });
    const override = sim.respond?.(url, init);
    if (override !== undefined) {
      return override;
    }
    // `URL` above is the fixture preview URL, so parse with the global.
    const u = new globalThis.URL(url);
    if (u.hostname === "api.github.com") {
      return githubAnswer(u, method, init);
    }
    if (u.pathname === "/live-commit.json") {
      const commit = sim.served.get(u.origin);
      return commit === undefined
        ? jsonResponse(404, { message: "Not Found" })
        : jsonResponse(200, { commit });
    }
    throw new Error(`unexpected fetch ${method} ${url}`);
  };

  const writes = (): SimCall[] =>
    calls.filter((call) => call.method === "POST" || call.method === "PATCH");

  const bodyOf = (call: SimCall | undefined): string => {
    const payload = call?.body as { body?: unknown } | undefined;
    return typeof payload?.body === "string" ? payload.body : "";
  };

  /** The sticky comment's current body: the lowest-id bot comment. */
  const commentBody = (): string => {
    const bot = sim.comments
      .filter((item) => item.user.type === "Bot")
      .sort((a, b) => a.id - b.id);
    return bot[0]?.body ?? "";
  };

  return { sim, calls, fetchFn, writes, bodyOf, commentBody };
}

type Harness = ReturnType<typeof createSim>;

const stdout: string[] = [];
const stderr: string[] = [];

/** Run one `sync` and hand back its result, writes and stdout. */
async function sync(
  harness: Harness,
  env: Record<string, string> = BASE_ENV,
): Promise<{
  result: { written: boolean; status?: string; id?: number };
  writes: SimCall[];
  out: string;
}> {
  stdout.length = 0;
  const result = (await main(["sync"], env, {
    fetch: harness.fetchFn,
  })) as { written: boolean; status?: string; id?: number };
  return { result, writes: harness.writes(), out: stdout.join("") };
}

beforeEach(() => {
  stdout.length = 0;
  stderr.length = 0;
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr.push(String(chunk));
    return true;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});
describe("renderComment", () => {
  const base = {
    prNumber: 12,
    runUrl: RUN_URL,
    exportArtifactUrl: `https://github.com/${REPO}/actions/runs/${PREVIEW_RUN_ID}/artifacts/5`,
    testReport: {
      name: `test-report-${SHA}-2`,
      url: `https://github.com/${REPO}/actions/runs/20/artifacts/8`,
    },
  };

  it("renders a current body with the served URL, SHA, links and no state cache", () => {
    const body = renderComment({
      ...base,
      status: "current",
      headSha: SHA,
      state: { url: URL, commit: SHA },
    });

    expect(body.split("\n")[0]).toBe(MARKER);
    expect(body).toContain("### Web preview for #12");
    expect(body).toContain(
      `**Current.** The preview serves commit \`${SHA}\`.`,
    );
    expect(body).toContain(`Preview: ${URL}`);
    expect(body).toContain(runLine());
    expect(body).toContain(`- Web export artifact: ${base.exportArtifactUrl}`);
    expect(body).toContain(
      `- Test report: [test-report-${SHA}-2](https://github.com/${REPO}/actions/runs/20/artifacts/8)`,
    );
    expect(body).toContain("Known limitations:");
    expectNoStateLine(body);
  });

  it("names an observed commit that is not this head, never as current", () => {
    const body = renderComment({
      ...base,
      status: "updating",
      headSha: SHA,
      state: { url: OLD_URL, commit: OLD_SHA },
      servedCommit: OBSERVED_SHA,
    });

    expect(body).toContain(`**Updating to \`${SHA}\`.**`);
    expect(body).toContain(
      `The preview at ${OLD_URL} serves \`${OBSERVED_SHA}\`; it is not this pull request's head.`,
    );
    expect(body).not.toContain("Current.");
    expect(body).not.toContain(OLD_SHA);
    expectNoStateLine(body);
  });

  it("says an observed head came from an unconfirmed deploy, never current", () => {
    const body = renderComment({
      ...base,
      status: "updating",
      headSha: SHA,
      state: { url: URL, commit: OLD_SHA },
      servedCommit: SHA,
    });

    expect(body).toContain(
      `The preview at ${URL} serves \`${SHA}\`, this head, but this run did not confirm it.`,
    );
    expect(body).not.toContain("Current.");
    expectNoStateLine(body);
  });

  it("says the preview could not be read and caches no commit", () => {
    const body = renderComment({
      ...base,
      status: "updating",
      headSha: SHA,
      state: { url: OLD_URL, commit: OLD_SHA },
      servedCommit: null,
    });

    expect(body).toContain(
      `The preview at ${OLD_URL} could not be read when this comment was written, so the commit it serves is unknown.`,
    );
    expect(body).not.toContain("it is not this pull request's head");
    expect(body).not.toContain("still serves");
    expectNoStateLine(body);
  });

  it("renders an updating body with no preview online yet", () => {
    const body = renderComment({
      ...base,
      status: "updating",
      headSha: SHA,
      state: null,
    });

    expect(body).toContain(
      "No preview is recorded for this pull request; a deploy this comment did not record may still be online.",
    );
    expect(body).not.toContain("Current.");
    expectNoStateLine(body);
  });

  it.each(["export", "deploy"])(
    "renders a stale body naming the failed %s stage and the observed commit",
    (failedStage) => {
      const body = renderComment({
        ...base,
        status: "stale",
        headSha: SHA,
        state: { url: OLD_URL, commit: OLD_SHA },
        servedCommit: OBSERVED_SHA,
        failedStage,
      });

      expect(body).toContain(
        `**Stale.** The ${failedStage} for commit \`${SHA}\` failed.`,
      );
      expect(body).toContain(
        `The preview at ${OLD_URL} serves \`${OBSERVED_SHA}\`; it is not this pull request's head.`,
      );
      expect(body).not.toContain("Current.");
      expectNoStateLine(body);
    },
  );

  it("renders a stale export body when the preview cannot be read", () => {
    const body = renderComment({
      ...base,
      status: "stale",
      headSha: SHA,
      state: { url: OLD_URL, commit: OLD_SHA },
      servedCommit: null,
      failedStage: "export",
    });

    expect(body).toContain(
      `**Stale.** The export for commit \`${SHA}\` failed.`,
    );
    expect(body).toContain(
      `The preview at ${OLD_URL} could not be read when this comment was written, so the commit it serves is unknown.`,
    );
    expect(body).not.toContain("it is not this pull request's head");
    expectNoStateLine(body);
  });

  it.each(["export", "deploy"])(
    "renders a cancelled %s stage as cancelled or timed out",
    (failedStage) => {
      const body = renderComment({
        ...base,
        status: "stale",
        headSha: SHA,
        state: null,
        failedStage,
        cancelled: true,
      });

      expect(body).toContain(
        `**Stale.** The ${failedStage} for commit \`${SHA}\` was cancelled or timed out.`,
      );
      expect(body).not.toContain("failed.");
      expect(body).toContain(
        "No preview is recorded for this pull request; a deploy this comment did not record may still be online.",
      );
    },
  );

  it("renders a deploy that reported success without serving the head", () => {
    const body = renderComment({
      ...base,
      status: "stale",
      headSha: SHA,
      state: { url: URL, commit: OLD_SHA },
      servedCommit: OBSERVED_SHA,
      failedStage: "deploy",
      deployReportedSuccess: true,
    });

    expect(body).toContain(
      "**Stale.** The deploy job reported success, but the preview does not serve this head.",
    );
    expect(body).toContain(
      `The preview at ${URL} serves \`${OBSERVED_SHA}\`; it is not this pull request's head.`,
    );
    expect(body).not.toContain("failed.");
    expect(body).not.toContain("Current.");
  });

  it("renders a closed body whose delete is still running", () => {
    const body = renderComment({
      prNumber: 12,
      runUrl: RUN_URL,
      status: "removing",
      headSha: SHA,
      state: { url: URL, commit: SHA },
      servedCommit: SHA,
    });

    expect(body).toContain(
      "**Closed.** Deleting preview pr-12 is in progress or has not run yet.",
    );
    expect(body).not.toContain("Web export artifact:");
    expect(body).not.toContain("Test report:");
    expect(body).toContain(runLine());
    expectNoStateLine(body);
  });

  it("renders a removed body with the run link, no preview URL and a null cache", () => {
    const body = renderComment({
      prNumber: 12,
      runUrl: RUN_URL,
      status: "removed",
      state: null,
    });

    expect(body).toContain(
      "**Removed.** The pull request is closed and preview pr-12 was deleted.",
    );
    expect(body).toContain(runLine());
    expect(body).not.toContain(URL);
    expect(body).not.toContain("Web export artifact:");
    expect(body).not.toContain("Test report:");
    expectNoStateLine(body);
  });

  it("renders a removal-failed body naming the observed commit", () => {
    const body = renderComment({
      prNumber: 12,
      runUrl: RUN_URL,
      status: "remove-failed",
      state: { url: OLD_URL, commit: OLD_SHA },
      servedCommit: OBSERVED_SHA,
    });

    expect(body).toContain(
      `**Removal failed.** The pull request is closed; the preview at ${OLD_URL} may still serve \`${OBSERVED_SHA}\` and is not current.`,
    );
    expect(body).not.toContain("Web export artifact:");
    expectNoStateLine(body);
  });

  it("renders a removal-failed body when the preview cannot be read", () => {
    const body = renderComment({
      prNumber: 12,
      runUrl: RUN_URL,
      status: "remove-failed",
      state: { url: OLD_URL, commit: OLD_SHA },
      servedCommit: null,
    });

    expect(body).toContain(
      `**Removal failed.** The pull request is closed; the preview at ${OLD_URL} could not be read and may still be online; it is not current.`,
    );
    expectNoStateLine(body);
  });

  it("renders a removal-failed body with no known state", () => {
    const body = renderComment({
      prNumber: 12,
      runUrl: RUN_URL,
      status: "remove-failed",
      state: null,
    });

    expect(body).toContain(
      "**Removal failed.** The pull request is closed; preview pr-12 may still be online and is not current.",
    );
    expectNoStateLine(body);
  });

  it("throws on an unknown status, an unknown stage, or a bare current", () => {
    expect(() =>
      renderComment({ prNumber: 12, runUrl: RUN_URL, status: "nope" }),
    ).toThrow(/unknown status/);
    expect(() =>
      renderComment({
        prNumber: 12,
        runUrl: RUN_URL,
        status: "stale",
        failedStage: "nope",
      }),
    ).toThrow(/unknown failed stage/);
    expect(() =>
      renderComment({ prNumber: 12, runUrl: RUN_URL, status: "current" }),
    ).toThrow(/current needs/);
  });
});

describe("deriveStatus", () => {
  const open = (
    jobs: Observed["jobs"],
    servedCommit: string | null | undefined = SHA,
  ): Observed => ({ prState: "open", headSha: SHA, jobs, servedCommit });

  it.each([
    ["the build job is missing (previews off)", open({}), null],
    ["the build job was skipped", open({ build: red(BUILD, "skipped") }), null],
    [
      "the build is queued",
      open({ build: queued(BUILD) }),
      { status: "updating" },
    ],
    [
      "the build is in progress",
      open({ build: running(BUILD) }),
      { status: "updating" },
    ],
    [
      "the build failed",
      open({ build: red(BUILD) }),
      { status: "stale", failedStage: "export" },
    ],
    [
      "the build timed out",
      open({ build: red(BUILD, "timed_out") }),
      { status: "stale", failedStage: "export" },
    ],
    [
      "the build was cancelled",
      open({ build: red(BUILD, "cancelled") }),
      { status: "stale", failedStage: "export", cancelled: true },
    ],
    [
      "the build is green and the deploy job is missing",
      open({ build: green(BUILD) }),
      { status: "updating" },
    ],
    [
      "the build is green and the deploy is queued",
      open({ build: green(BUILD), deploy: queued(DEPLOY) }),
      { status: "updating" },
    ],
    [
      "the build is green and the deploy is in progress",
      open({ build: green(BUILD), deploy: running(DEPLOY) }),
      { status: "updating" },
    ],
    [
      "the deploy failed",
      open({ build: green(BUILD), deploy: red(DEPLOY) }),
      { status: "stale", failedStage: "deploy" },
    ],
    [
      "the deploy timed out",
      open({ build: green(BUILD), deploy: red(DEPLOY, "timed_out") }),
      { status: "stale", failedStage: "deploy" },
    ],
    [
      "the deploy was skipped",
      open({ build: green(BUILD), deploy: red(DEPLOY, "skipped") }),
      { status: "stale", failedStage: "deploy" },
    ],
    [
      "the deploy was cancelled",
      open({ build: green(BUILD), deploy: red(DEPLOY, "cancelled") }),
      { status: "stale", failedStage: "deploy", cancelled: true },
    ],
    [
      "the deploy is green and the preview serves this head",
      open({ build: green(BUILD), deploy: green(DEPLOY) }, SHA),
      { status: "current" },
    ],
    [
      "the deploy is green and the preview serves another commit",
      open({ build: green(BUILD), deploy: green(DEPLOY) }, OBSERVED_SHA),
      {
        status: "stale",
        failedStage: "deploy",
        deployReportedSuccess: true,
      },
    ],
    [
      "the deploy is green and the preview cannot be read",
      open({ build: green(BUILD), deploy: green(DEPLOY) }, null),
      {
        status: "stale",
        failedStage: "deploy",
        deployReportedSuccess: true,
      },
    ],
  ])("derives an open PR's status when %s", (_label, observed, expected) => {
    expect(deriveStatus(observed)).toEqual(expected);
  });

  it.each([
    ["the delete succeeded", { remove: green(REMOVE) }, { status: "removed" }],
    ["the delete failed", { remove: red(REMOVE) }, { status: "remove-failed" }],
    [
      "the delete timed out",
      { remove: red(REMOVE, "timed_out") },
      { status: "remove-failed" },
    ],
    [
      "the delete was cancelled",
      { remove: red(REMOVE, "cancelled") },
      { status: "remove-failed" },
    ],
    [
      "the delete was skipped, so no preview was deleted",
      { remove: red(REMOVE, "skipped") },
      { status: "remove-failed" },
    ],
    [
      "the delete job is missing",
      { build: green(BUILD) },
      { status: "removing" },
    ],
    [
      "the delete is queued",
      { remove: queued(REMOVE) },
      { status: "removing" },
    ],
    [
      "the delete is in progress",
      { remove: running(REMOVE) },
      { status: "removing" },
    ],
  ])("derives a closed PR's status when %s", (_label, jobs, expected) => {
    expect(
      deriveStatus({
        prState: "closed",
        headSha: SHA,
        jobs,
        servedCommit: null,
      }),
    ).toEqual(expected);
  });

  it("reads the PR state before any job: an open PR without a build has nothing to say", () => {
    expect(
      deriveStatus({
        prState: "open",
        headSha: SHA,
        jobs: {},
        servedCommit: SHA,
      }),
    ).toBeNull();
  });
});

/** One web-preview run at the PR head with the given jobs. */
const oneRun = (
  jobs: SimJob[],
  id = PREVIEW_RUN_ID,
  displayTitle?: string,
): SimRun[] => [
  {
    id,
    head_sha: SHA,
    jobs,
    event: "pull_request",
    pull_requests: [{ number: 12 }],
    head_branch: "feature/shared-head",
    head_repository: { full_name: REPO },
    ...(displayTitle === undefined ? {} : { display_title: displayTitle }),
    run_attempt: 1,
  },
];

const previewArtifacts = (
  ...artifacts: SimArtifact[]
): Map<number, SimArtifact[]> => new Map([[PREVIEW_RUN_ID, artifacts]]);

describe("main (sync)", () => {
  it("creates a current comment and sends the token only as a header", async () => {
    const harness = createSim({
      runs: oneRun([green(BUILD), green(DEPLOY)]),
      artifacts: previewArtifacts({
        id: 5,
        name: "web-preview-dist",
        expired: false,
      }),
    });

    const { result, writes, out } = await sync(harness, hintEnv());

    expect(writes).toHaveLength(1);
    expect(writes[0]?.method).toBe("POST");
    const body = harness.bodyOf(writes[0]);
    expect(body.split("\n")[0]).toBe(MARKER);
    expect(body).toContain("### Web preview for #12");
    expect(body).toContain(
      `**Current.** The preview serves commit \`${SHA}\`.`,
    );
    expect(body).toContain(`Preview: ${URL}`);
    expect(body).toContain(runLine());
    expect(body).toContain(
      `- Web export artifact: https://github.com/${REPO}/actions/runs/${PREVIEW_RUN_ID}/artifacts/5`,
    );
    expectNoStateLine(body);
    expect(result).toEqual({ written: true, status: "current", id: 500 });
    expect(out).toContain("pr-comment: created comment 500 (current)");
    for (const call of harness.calls.filter((entry) => isApiUrl(entry.url))) {
      expect(call.init.headers?.Authorization).toBe(`Bearer ${TOKEN}`);
      expect(call.init.headers?.Accept).toBe("application/vnd.github+json");
      expect(call.init.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("edits the sticky comment in place instead of creating a second one", async () => {
    const harness = createSim({
      runs: oneRun([green(BUILD), green(DEPLOY)]),
      comments: [botComment(7, storedBody({ url: OLD_URL, commit: OLD_SHA }))],
    });

    const { writes } = await sync(harness, hintEnv());

    expect(writes).toHaveLength(1);
    expect(writes[0]?.method).toBe("PATCH");
    expect(writes[0]?.url).toBe(`${API}/repos/${REPO}/issues/comments/7`);
    expect(harness.sim.comments).toHaveLength(1);
    expect(harness.commentBody()).toContain(
      `**Current.** The preview serves commit \`${SHA}\`.`,
    );
  });

  it("uses the deterministic preview URL while the deploy runs, not the cached URL", async () => {
    const harness = createSim({
      runs: oneRun([green(BUILD), running(DEPLOY)]),
      comments: [botComment(7, storedBody({ url: OLD_URL, commit: OLD_SHA }))],
      served: new Map([[URL, OBSERVED_SHA]]),
    });

    const { writes, out } = await sync(harness);

    const body = harness.bodyOf(writes[0]);
    expect(body).toContain(`**Updating to \`${SHA}\`.**`);
    expect(body).toContain(
      `The preview at ${URL} serves \`${OBSERVED_SHA}\`; it is not this pull request's head.`,
    );
    expect(body).not.toContain(OLD_URL);
    expect(body).not.toContain("Current.");
    expectNoStateLine(body);
    expect(out).toContain("pr-comment: updated comment 7 (updating)");
  });

  it("ignores a DEPLOYED_URL hint and legacy cached URL", async () => {
    const harness = createSim({
      runs: oneRun([queued(BUILD)]),
      comments: [botComment(7, storedBody({ url: OLD_URL, commit: OLD_SHA }))],
    });

    const { writes } = await sync(harness, hintEnv("https://evil.example.com"));

    const body = harness.bodyOf(writes[0]);
    expect(body).toContain(`The preview at ${URL}`);
    expect(body).not.toContain(OLD_URL);
    expect(body).not.toContain("evil.example.com");
    expectNoStateLine(body);
  });

  it("marks the comment stale in the export stage and observes the deterministic URL", async () => {
    const harness = createSim({ runs: oneRun([red(BUILD)]) });

    const { writes } = await sync(harness);

    const body = harness.bodyOf(writes[0]);
    expect(body).toContain(
      `**Stale.** The export for commit \`${SHA}\` failed.`,
    );
    expect(body).toContain(
      `The preview at ${URL} serves \`${SHA}\`, this head, but this run did not confirm it.`,
    );
    expect(body).not.toContain("Current.");
    expectNoStateLine(body);
  });

  it("marks the comment stale in the deploy stage after a failed deploy", async () => {
    const harness = createSim({
      runs: oneRun([green(BUILD), red(DEPLOY)]),
      comments: [botComment(7, storedBody({ url: URL, commit: OLD_SHA }))],
    });

    const { writes } = await sync(harness, hintEnv());

    const body = harness.bodyOf(writes[0]);
    expect(body).toContain(
      `**Stale.** The deploy for commit \`${SHA}\` failed.`,
    );
    // The preview already serves the head, but this deploy did not confirm it.
    expect(body).toContain(
      `The preview at ${URL} serves \`${SHA}\`, this head, but this run did not confirm it.`,
    );
    expect(body).not.toContain("Current.");
    expectNoStateLine(body);
  });

  it("marks the displaced first deploy current from the deterministic URL without a hint or cache", async () => {
    const harness = createSim({
      runs: oneRun([green(BUILD), green(DEPLOY)]),
      served: new Map([[URL, SHA]]),
    });

    const { writes } = await sync(harness, BASE_ENV);

    const body = harness.bodyOf(writes[0]);
    expect(body).toContain(
      `**Current.** The preview serves commit \`${SHA}\`.`,
    );
    expect(body).toContain(`Preview: ${URL}`);
    expect(body.match(/^Preview: (.+)$/m)?.[1]).toBe(URL);
    expectNoStateLine(body);
  });

  it("marks the comment stale when a green deploy does not serve the head", async () => {
    const harness = createSim({
      runs: oneRun([green(BUILD), green(DEPLOY)]),
      comments: [botComment(7, storedBody({ url: URL, commit: OLD_SHA }))],
      served: new Map([[URL, OBSERVED_SHA]]),
    });

    const { writes } = await sync(harness, hintEnv());

    const body = harness.bodyOf(writes[0]);
    expect(body).toContain(
      "**Stale.** The deploy job reported success, but the preview does not serve this head.",
    );
    expect(body).toContain(
      `The preview at ${URL} serves \`${OBSERVED_SHA}\`; it is not this pull request's head.`,
    );
    expect(body).not.toContain("Current.");
  });

  it.each<[string, () => FakeResponse]>([
    [
      "times out",
      () => {
        throw new Error("The operation was aborted due to timeout");
      },
    ],
    ["returns a non-200", () => jsonResponse(503, { message: "unavailable" })],
  ])(
    "marks a green deploy stale once when the preview probe %s",
    async (_label, answer) => {
      const harness = createSim({
        runs: oneRun([green(BUILD), green(DEPLOY)]),
        served: new Map([[URL, SHA]]),
        respond: (url) =>
          url.endsWith("/live-commit.json") ? answer() : undefined,
      });

      const { result, writes } = await sync(harness, hintEnv());

      const body = harness.bodyOf(writes[0]);
      expect(result.status).toBe("stale");
      expect(body).toContain(
        `**Stale.** The deploy job reported success, but the preview at ${URL} could not be read, so this head is not confirmed.`,
      );
      expect(body).not.toContain("does not serve");
      expect(body).not.toContain("it is not this pull request's head");
      expect(body).not.toContain("Current.");
      expect(body.match(/could not be read/g)).toHaveLength(1);
    },
  );

  it("marks the comment stale when the build was cancelled", async () => {
    const harness = createSim({ runs: oneRun([red(BUILD, "cancelled")]) });

    const { writes } = await sync(harness);

    const body = harness.bodyOf(writes[0]);
    expect(body).toContain(
      `**Stale.** The export for commit \`${SHA}\` was cancelled or timed out.`,
    );
    expect(body).not.toContain("failed.");
  });

  it("marks the comment removed when the PR is closed and the delete succeeded", async () => {
    const harness = createSim({
      prState: "closed",
      runs: oneRun([green(REMOVE)], 300),
      comments: [botComment(7, storedBody({ url: URL, commit: SHA }))],
    });

    const { result, writes } = await sync(harness);

    const body = harness.bodyOf(writes[0]);
    expect(body).toContain(
      "**Removed.** The pull request is closed and preview pr-12 was deleted.",
    );
    expect(body).not.toContain("Web export artifact:");
    expect(body).not.toContain("Test report:");
    expectNoStateLine(body);
    expect(result).toEqual({ written: true, status: "removed", id: 7 });
  });

  it("marks the comment remove-failed with the observed commit when the delete failed", async () => {
    const harness = createSim({
      prState: "closed",
      runs: oneRun([red(REMOVE)], 300),
      comments: [botComment(7, storedBody({ url: OLD_URL, commit: OLD_SHA }))],
      served: new Map([[URL, OBSERVED_SHA]]),
    });

    const { writes } = await sync(harness);

    const body = harness.bodyOf(writes[0]);
    expect(body).toContain(
      `**Removal failed.** The pull request is closed; the preview at ${URL} may still serve \`${OBSERVED_SHA}\` and is not current.`,
    );
    expectNoStateLine(body);
  });

  it("says the delete is in progress before the closed run's delete finishes", async () => {
    const harness = createSim({
      prState: "closed",
      runs: oneRun([queued(REMOVE)], 300),
    });

    const { writes } = await sync(harness);

    expect(harness.bodyOf(writes[0])).toContain(
      "**Closed.** Deleting preview pr-12 is in progress or has not run yet.",
    );
  });

  it("writes nothing when no web preview run exists for the head", async () => {
    const harness = createSim({ runs: [] });

    const { result, writes, out } = await sync(harness, hintEnv());

    expect(writes).toHaveLength(0);
    expect(harness.sim.comments).toHaveLength(0);
    expect(result).toEqual({ written: false });
    expect(out).toContain(
      `pr-comment: no web preview run for ${SHA} yet; comment unchanged`,
    );
  });

  it("selects each PR's own run when two PRs share a head SHA", async () => {
    const sharedRuns: SimRun[] = [
      {
        ...oneRun([green(BUILD), red(DEPLOY)], 200)[0]!,
        display_title: "Web preview #12",
        pull_requests: [{ number: 12 }, { number: 13 }],
      },
      {
        ...oneRun([green(REMOVE)], 201)[0]!,
        display_title: "Web preview #13",
        pull_requests: [{ number: 12 }, { number: 13 }],
      },
    ];
    const pr12 = createSim({ runs: sharedRuns, prNumber: 12 });
    const pr13 = createSim({
      runs: sharedRuns,
      prNumber: 13,
      prState: "closed",
    });

    const first = await sync(pr12, { ...BASE_ENV, PR_NUMBER: "12" });
    const second = await sync(pr13, { ...BASE_ENV, PR_NUMBER: "13" });
    const firstBody = pr12.bodyOf(first.writes[0]);
    const secondBody = pr13.bodyOf(second.writes[0]);

    expect(firstBody).toContain(
      `**Stale.** The deploy for commit \`${SHA}\` failed.`,
    );
    expect(firstBody).not.toContain("**Removed.**");
    expect(secondBody).toContain(
      "**Removed.** The pull request is closed and preview pr-13 was deleted.",
    );
    expect(secondBody).not.toContain("deploy for commit");
  });

  it("accepts a run titled for this PR with an empty pull_requests list and ignores all other titles", async () => {
    const matching = (
      id: number,
      displayTitle: string | null,
      jobs: SimJob[],
    ): SimRun => ({
      ...oneRun(jobs, id)[0]!,
      display_title: displayTitle,
      pull_requests: [],
      head_branch: "feature/shared-head",
      head_repository: { full_name: REPO },
    });
    const ignored = (id: number, displayTitle: string | null): SimRun => ({
      ...matching(id, displayTitle, [red(BUILD)]),
      pull_requests: [{ number: 12 }],
    });
    const harness = createSim({
      runs: [
        matching(200, "Web preview #12", [green(BUILD), green(DEPLOY)]),
        ignored(300, "Web preview #13"),
        ignored(400, "Web preview #120"),
        ignored(500, "web preview #12 "),
        ignored(600, null),
        { ...ignored(700, "Web preview #12"), event: "push" },
      ],
    });

    const { writes } = await sync(harness, BASE_ENV);

    expect(harness.bodyOf(writes[0])).toContain(
      `**Current.** The preview serves commit \`${SHA}\`.`,
    );
    expect(harness.bodyOf(writes[0])).toContain(runLine("200"));
  });

  it.each([
    ["missing", [] as SimJob[]],
    ["skipped", [red(BUILD, "skipped")]],
  ])("writes nothing when the build job is %s", async (_label, jobs) => {
    const harness = createSim({ runs: oneRun(jobs) });

    const { result, writes, out } = await sync(harness, hintEnv());

    expect(writes).toHaveLength(0);
    expect(result).toEqual({ written: false });
    expect(out).toContain(
      `pr-comment: no preview build for ${SHA}; comment unchanged`,
    );
  });

  it("links the highest-attempt ci.yml test report for the head", async () => {
    const harness = createSim({
      runs: oneRun([green(BUILD), green(DEPLOY)]),
      ciRuns: [{ id: 20, head_sha: SHA, path: ".github/workflows/ci.yml" }],
      artifacts: new Map([
        [20, [{ id: 6, name: `test-report-${SHA}-2`, expired: false }]],
      ]),
    });

    const { writes } = await sync(harness, hintEnv());

    expect(harness.bodyOf(writes[0])).toContain(
      `- Test report: [test-report-${SHA}-2](https://github.com/${REPO}/actions/runs/20/artifacts/6)`,
    );
  });

  it("links each PR's own ci.yml test report when two PRs share a head SHA", async () => {
    const URL_13 = `https://pr-13-guia-la-preview.${SUBDOMAIN}.workers.dev`;
    const sharedCiRuns: SimCiRun[] = [
      {
        id: 20,
        head_sha: SHA,
        path: ".github/workflows/ci.yml",
        event: "pull_request",
        pull_requests: [{ number: 12 }],
        head_branch: "feature/shared-head",
        head_repository: { full_name: REPO },
      },
      {
        id: 21,
        head_sha: SHA,
        path: ".github/workflows/ci.yml",
        event: "pull_request",
        pull_requests: [{ number: 13 }],
        head_branch: "feature/shared-head",
        head_repository: { full_name: REPO },
      },
    ];
    const artifacts = new Map<number, SimArtifact[]>([
      [20, [{ id: 6, name: `test-report-${SHA}-2`, expired: false }]],
      [21, [{ id: 7, name: `test-report-${SHA}-4`, expired: false }]],
    ]);
    const sharedRuns: SimRun[] = [
      {
        ...oneRun([green(BUILD), green(DEPLOY)], 200)[0]!,
        pull_requests: [{ number: 12 }],
      },
      {
        ...oneRun([green(BUILD), green(DEPLOY)], 201)[0]!,
        pull_requests: [{ number: 13 }],
      },
    ];
    const served = new Map([
      [URL, SHA],
      [URL_13, SHA],
    ]);
    const pr12 = createSim({
      runs: sharedRuns,
      ciRuns: sharedCiRuns,
      artifacts,
      served,
      prNumber: 12,
    });
    const pr13 = createSim({
      runs: sharedRuns,
      ciRuns: sharedCiRuns,
      artifacts,
      served,
      prNumber: 13,
    });

    const first = await sync(pr12, { ...BASE_ENV, PR_NUMBER: "12" });
    const second = await sync(pr13, { ...BASE_ENV, PR_NUMBER: "13" });
    const firstBody = pr12.bodyOf(first.writes[0]);
    const secondBody = pr13.bodyOf(second.writes[0]);

    expect(firstBody).toContain(
      `- Test report: [test-report-${SHA}-2](https://github.com/${REPO}/actions/runs/20/artifacts/6)`,
    );
    expect(firstBody).not.toContain("/actions/runs/21/artifacts/7");
    expect(secondBody).toContain(
      `- Test report: [test-report-${SHA}-4](https://github.com/${REPO}/actions/runs/21/artifacts/7)`,
    );
    expect(secondBody).not.toContain("/actions/runs/20/artifacts/6");

    // PR 13 closed, so GitHub emptied its newer run's pull_requests: PR 12
    // must still link its own older report, never that newer run.
    const closedCiRuns: SimCiRun[] = [
      sharedCiRuns[0]!,
      { ...sharedCiRuns[1]!, pull_requests: [] },
    ];
    const closedPr12 = createSim({
      runs: sharedRuns,
      ciRuns: closedCiRuns,
      artifacts,
      served,
      prNumber: 12,
    });

    const closed = await sync(closedPr12, { ...BASE_ENV, PR_NUMBER: "12" });
    const closedBody = closedPr12.bodyOf(closed.writes[0]);

    expect(closedBody).toContain(
      `- Test report: [test-report-${SHA}-2](https://github.com/${REPO}/actions/runs/20/artifacts/6)`,
    );
    expect(closedBody).not.toContain("/actions/runs/21/artifacts/7");
  });

  it("still writes the comment when the test report lookup fails", async () => {
    const harness = createSim({
      runs: oneRun([green(BUILD), green(DEPLOY)]),
      respond: (url) =>
        url === `${API}/repos/${REPO}/actions/runs?head_sha=${SHA}&per_page=100`
          ? textResponse(200, "not json")
          : undefined,
    });

    const { writes } = await sync(harness, hintEnv());

    expect(writes).toHaveLength(1);
    expect(harness.bodyOf(writes[0])).toContain(
      `- Test report: not found for commit \`${SHA}\` when this comment was written (the CI E2E job may still be running)`,
    );
  });

  it("links the highest-id unexpired export artifact and ignores other names", async () => {
    const harness = createSim({
      runs: oneRun([green(BUILD), green(DEPLOY)]),
      artifacts: previewArtifacts(
        { id: 2, name: "web-preview-dist", expired: false },
        { id: 9, name: `web-export-${SHA}-preview`, expired: false },
        { id: 12, name: `web-export-${SHA}-preview-2`, expired: true },
        { id: 14, name: `test-report-${SHA}-1`, expired: false },
        { id: 15, name: "web-preview-dist-old", expired: false },
      ),
    });

    const { writes } = await sync(harness, hintEnv());

    expect(harness.bodyOf(writes[0])).toContain(
      `- Web export artifact: https://github.com/${REPO}/actions/runs/${PREVIEW_RUN_ID}/artifacts/9`,
    );
  });

  it("omits the export artifact when none is unexpired, when there is none, or when the lookup fails", async () => {
    const cases: Array<[string, Harness]> = [
      [
        "all expired",
        createSim({
          runs: oneRun([green(BUILD), green(DEPLOY)]),
          artifacts: previewArtifacts({
            id: 9,
            name: "web-preview-dist",
            expired: true,
          }),
        }),
      ],
      ["none", createSim({ runs: oneRun([green(BUILD), green(DEPLOY)]) })],
      [
        "unreadable",
        createSim({
          runs: oneRun([green(BUILD), green(DEPLOY)]),
          respond: (url) =>
            url.includes("/artifacts?") ? jsonResponse(500, {}) : undefined,
        }),
      ],
    ];
    for (const [label, harness] of cases) {
      const { writes } = await sync(harness, hintEnv());
      expect(
        harness.bodyOf(writes[0]),
        `export artifact case: ${label}`,
      ).toContain("- Web export artifact: none for this run");
    }
  });

  it("ignores the obsolete job-result environment entirely", async () => {
    const harness = createSim({ runs: oneRun([queued(BUILD)]) });

    const { writes } = await sync(harness, {
      ...hintEnv(),
      BUILD_RESULT: "success",
      DEPLOY_RESULT: "success",
      REMOVE_RESULT: "success",
      EXPORT_ARTIFACT_URL: "https://example.com/report",
      HEAD_SHA: OLD_SHA,
    });

    const body = harness.bodyOf(writes[0]);
    // The run is still building: no job-result variable may claim current.
    expect(body).toContain(`**Updating to \`${SHA}\`.**`);
    expect(body).not.toContain("Current.");
    expect(body).not.toContain("example.com");
    expect(body).not.toContain(OLD_SHA);
  });
});

describe("sticky comment lookup", () => {
  it("edits the bot comment it finds on page 2 instead of creating a second one", async () => {
    const filler = Array.from({ length: 100 }, (_, index) =>
      personComment(1000 + index, "a comment"),
    );
    const harness = createSim({
      runs: oneRun([queued(BUILD)]),
      comments: [...filler, botComment(7, storedBody(null))],
    });

    const { writes } = await sync(harness, hintEnv());

    expect(writes).toHaveLength(1);
    expect(writes[0]?.method).toBe("PATCH");
    expect(writes[0]?.url).toBe(`${API}/repos/${REPO}/issues/comments/7`);
  });

  it("ignores a marker comment by a person and observes the deterministic preview", async () => {
    const harness = createSim({
      runs: oneRun([queued(BUILD)]),
      comments: [
        personComment(7, storedBody({ url: OLD_URL, commit: OLD_SHA })),
      ],
    });

    const { writes } = await sync(harness);

    expect(writes).toHaveLength(1);
    expect(writes[0]?.method).toBe("POST");
    const body = harness.bodyOf(writes[0]);
    // Its legacy state was never read; the deterministic URL is still observed.
    expect(body).toContain(
      `The preview at ${URL} serves \`${SHA}\`, this head, but this run did not confirm it.`,
    );
    expect(body).not.toContain(OLD_URL);
    expectNoStateLine(body);
    expect(harness.sim.comments).toHaveLength(2);
  });

  it("edits the lowest-id bot comment when several carry the marker", async () => {
    const harness = createSim({
      runs: oneRun([queued(BUILD)]),
      comments: [
        botComment(9, storedBody(null)),
        botComment(3, storedBody(null)),
      ],
    });

    const { writes } = await sync(harness, hintEnv());

    expect(writes[0]?.url).toBe(`${API}/repos/${REPO}/issues/comments/3`);
  });
});

describe("convergence", () => {
  it("lets a late sync from an older run re-render the newest run's state, not its own", async () => {
    const harness = createSim({
      runs: [
        { id: 100, head_sha: OLD_SHA, jobs: [green(BUILD), green(DEPLOY)] },
        {
          id: PREVIEW_RUN_ID,
          head_sha: SHA,
          jobs: [green(BUILD), green(DEPLOY)],
        },
      ],
    });

    const newest = await sync(harness, { ...hintEnv(), GITHUB_RUN_ID: "900" });
    expect(newest.result).toEqual({
      written: true,
      status: "current",
      id: 500,
    });
    const newestText = harness.commentBody();
    expect(newestText).toContain(
      `**Current.** The preview serves commit \`${SHA}\`.`,
    );

    await sync(harness, { ...BASE_ENV, GITHUB_RUN_ID: "100" });

    const final = harness.commentBody();
    // The late caller renders the observed newest run, byte for byte.
    expect(final).toBe(newestText);
    expect(final).toContain(runLine());
    expect(final).toContain(
      `**Current.** The preview serves commit \`${SHA}\`.`,
    );
    expect(final).not.toContain(OLD_SHA);
    expect(harness.sim.comments).toHaveLength(1);
  });

  it.each([
    ["the newest run's job first", ["200", "100"]],
    ["the older run's job first", ["100", "200"]],
  ])(
    "keeps the newest terminal state when the newest terminal job is displaced (%s)",
    async (_label, order) => {
      const harness = createSim({
        runs: [
          { id: 100, head_sha: SHA, jobs: [green(BUILD), green(DEPLOY)] },
          { id: 200, head_sha: SHA, jobs: [green(BUILD), red(DEPLOY)] },
        ],
      });

      for (const runId of order) {
        await sync(harness, { ...hintEnv(), GITHUB_RUN_ID: runId });
      }

      const final = harness.commentBody();
      expect(final).toContain(
        `**Stale.** The deploy for commit \`${SHA}\` failed.`,
      );
      expect(final).not.toContain("**Current.**");
      const expected = renderComment({
        status: "stale",
        failedStage: "deploy",
        prNumber: 12,
        headSha: SHA,
        state: { url: URL, commit: SHA },
        servedCommit: SHA,
        runUrl: RUN_URL,
      });
      expect(final).toBe(expected);
    },
  );

  it.each([
    ["the newest run's job first", ["200", "100"]],
    ["the older run's job first", ["100", "200"]],
  ])(
    "keeps the newest attempt's failed export after a re-run at the same SHA (%s)",
    async (_label, order) => {
      const harness = createSim({
        runs: [
          { id: 100, head_sha: SHA, jobs: [green(BUILD), green(DEPLOY)] },
          {
            id: 200,
            head_sha: SHA,
            jobs: [red(BUILD), red(DEPLOY, "skipped")],
          },
        ],
      });

      for (const runId of order) {
        await sync(harness, { ...hintEnv(), GITHUB_RUN_ID: runId });
      }

      const final = harness.commentBody();
      expect(final).toContain(
        `**Stale.** The export for commit \`${SHA}\` failed.`,
      );
      expect(final).not.toContain("**Current.**");
      expect(final).toContain(
        `The preview at ${URL} serves \`${SHA}\`, this head, but this run did not confirm it.`,
      );
    },
  );

  it.each([
    ["caller A before the transition", ["700", "800"]],
    ["caller B before the transition", ["800", "700"]],
  ])(
    "observes attempt 2 after a same-run-id re-run (%s)",
    async (_label, callers) => {
      const run = {
        ...oneRun([], PREVIEW_RUN_ID)[0]!,
        attemptJobs: {
          1: [green(BUILD), red(DEPLOY)],
          2: [green(BUILD), green(DEPLOY)],
        },
      };
      const harness = createSim({ runs: [run] });

      await sync(harness, {
        ...BASE_ENV,
        GITHUB_RUN_ID: callers[0],
      });
      expect(harness.commentBody()).toContain(
        `**Stale.** The deploy for commit \`${SHA}\` failed.`,
      );

      run.run_attempt = 2;
      const second = await sync(harness, {
        ...BASE_ENV,
        GITHUB_RUN_ID: callers[1],
      });

      const final = harness.commentBody();
      expect(final).toContain(
        `**Current.** The preview serves commit \`${SHA}\`.`,
      );
      expect(final).toContain(
        `- Workflow run: https://github.com/${REPO}/actions/runs/${PREVIEW_RUN_ID}/attempts/2`,
      );
      expect(final).not.toContain("attempts/1");
      expect(second.result).toEqual({
        written: true,
        status: "current",
        id: 500,
      });
    },
  );

  it("edits the comment to Current on a partial re-run that carries over the build job at attempt 2", async () => {
    const run: SimRun = {
      ...oneRun([], PREVIEW_RUN_ID)[0]!,
      run_attempt: 1,
      attemptJobs: {
        1: [green(BUILD), red(DEPLOY)],
        2: [{ ...green(BUILD), run_attempt: 2 }, green(DEPLOY)],
      },
    };
    const harness = createSim({ runs: [run] });

    const first = await sync(harness, { ...BASE_ENV, GITHUB_RUN_ID: "700" });
    expect(first.result).toEqual({
      written: true,
      status: "stale",
      id: 500,
    });
    expect(harness.commentBody()).toContain(
      `**Stale.** The deploy for commit \`${SHA}\` failed.`,
    );

    run.run_attempt = 2;
    const second = await sync(harness, { ...BASE_ENV, GITHUB_RUN_ID: "800" });

    expect(second.result).toEqual({
      written: true,
      status: "current",
      id: 500,
    });
    expect(harness.sim.comments).toHaveLength(1);
    expect(second.writes.map((call) => call.method)).toEqual(["POST", "PATCH"]);
    const final = harness.commentBody();
    expect(final).toContain(
      `**Current.** The preview serves commit \`${SHA}\`.`,
    );
    expect(final).toContain(
      `- Workflow run: https://github.com/${REPO}/actions/runs/${PREVIEW_RUN_ID}/attempts/2`,
    );
  });

  it("reads jobs for the observed attempt when the run advances before the jobs read", async () => {
    const run: SimRun = {
      ...oneRun([], PREVIEW_RUN_ID)[0]!,
      run_attempt: 1,
      attemptJobs: {
        1: [green(BUILD), red(DEPLOY)],
        2: [green(BUILD), green(DEPLOY)],
      },
    };
    const harness = createSim({
      runs: [run],
      served: new Map([[URL, SHA]]),
      respond: (url) => {
        if (url.includes("/jobs")) {
          run.run_attempt = 2;
        }
        return undefined;
      },
    });

    const { result, writes } = await sync(harness, BASE_ENV);

    const body = harness.bodyOf(writes[0]);
    expect(result.status).toBe("stale");
    expect(body).toContain(
      `**Stale.** The deploy for commit \`${SHA}\` failed.`,
    );
    expect(body).not.toContain("**Current.**");
    expect(body).toContain(
      `- Workflow run: https://github.com/${REPO}/actions/runs/${PREVIEW_RUN_ID}/attempts/1`,
    );
    expect(body).not.toContain("attempts/2");
  });

  it("ignores a job whose run_attempt differs from the observed attempt", async () => {
    const run: SimRun = {
      ...oneRun([], PREVIEW_RUN_ID)[0]!,
      run_attempt: 2,
      jobs: [
        { ...green(BUILD), run_attempt: 2 },
        { ...red(DEPLOY), run_attempt: 1 },
      ],
    };
    const harness = createSim({ runs: [run] });

    const { result, writes } = await sync(harness, BASE_ENV);

    const body = harness.bodyOf(writes[0]);
    expect(result.status).toBe("updating");
    expect(body).toContain(`**Updating to \`${SHA}\`.**`);
    expect(body).not.toContain("deploy for commit");
  });

  it("omits the attempts link suffix when the observed run_attempt is not positive", async () => {
    const run = {
      ...oneRun([green(BUILD), green(DEPLOY)])[0]!,
      run_attempt: 0,
    };
    const harness = createSim({ runs: [run] });

    await sync(harness, BASE_ENV);

    const body = harness.commentBody();
    expect(body).toContain(
      `- Workflow run: https://github.com/${REPO}/actions/runs/${PREVIEW_RUN_ID}`,
    );
    expect(body).not.toContain("/attempts/");
  });

  it("writes nothing when the PR closes mid-run, and the next sync reports the closed run", async () => {
    const harness = createSim({ runs: oneRun([running(BUILD)]) });
    harness.sim.onPull = (count) => {
      if (count === 2) {
        harness.sim.prState = "closed";
        harness.sim.runs = oneRun([queued(REMOVE)], 300);
      }
    };

    const first = await sync(harness, hintEnv());

    expect(first.writes).toHaveLength(0);
    expect(harness.sim.comments).toHaveLength(0);
    expect(first.out).toContain(
      "pr-comment: pull request changed while writing; leaving the comment to the next job",
    );

    harness.sim.onPull = undefined;
    const closedRun = await sync(harness);
    expect(closedRun.result).toEqual({
      written: true,
      status: "removing",
      id: 500,
    });
    expect(harness.commentBody()).toContain(
      "**Closed.** Deleting preview pr-12 is in progress or has not run yet.",
    );

    harness.sim.runs = oneRun([green(REMOVE)], 300);
    const removed = await sync(harness);
    expect(removed.result).toEqual({
      written: true,
      status: "removed",
      id: 500,
    });
    expect(harness.commentBody()).toContain(
      "**Removed.** The pull request is closed and preview pr-12 was deleted.",
    );
    expectNoStateLine(harness.commentBody());
  });

  it("ignores a late caller's old DEPLOYED_URL and keeps deterministic text", async () => {
    const harness = createSim({
      runs: oneRun([green(BUILD), green(DEPLOY)]),
      comments: [botComment(7, storedBody({ url: URL, commit: SHA }))],
      served: new Map([
        [URL, SHA],
        [OLD_URL, OLD_SHA],
      ]),
    });

    const { writes } = await sync(harness, hintEnv(OLD_URL));

    const body = harness.bodyOf(writes[0]);
    expect(body).toContain(
      `**Current.** The preview serves commit \`${SHA}\`.`,
    );
    expect(body).toContain(`Preview: ${URL}`);
    expect(body).not.toContain(OLD_URL);
    expect(body).not.toContain(OLD_SHA);
    expect(body.match(/^Preview: (.+)$/m)?.[1]).toBe(URL);
    expectNoStateLine(body);
  });

  it("writes once when two syncs observe the same state", async () => {
    const harness = createSim({
      runs: oneRun([green(BUILD), green(DEPLOY)]),
    });

    const first = await sync(harness, hintEnv());
    expect(first.writes).toHaveLength(1);

    const second = await sync(harness, {
      ...BASE_ENV,
      GITHUB_RUN_ID: "987654321",
    });
    expect(second.result).toEqual({
      written: false,
      status: "current",
      id: 500,
    });
    // The cumulative write list still holds one write: the second was a no-op.
    expect(second.writes).toHaveLength(1);
    expect(second.out).toContain("pr-comment: comment already up to date");
    expect(harness.sim.comments).toHaveLength(1);
  });

  it("writes Current for a PR when a newer other-PR close run shares its head", async () => {
    const harness = createSim({
      prNumber: 12,
      runs: [
        oneRun([green(BUILD), green(DEPLOY)], 200, "Web preview #12")[0]!,
        {
          id: 300,
          head_sha: SHA,
          jobs: [red(BUILD, "skipped"), red(DEPLOY, "skipped"), green(REMOVE)],
          event: "pull_request",
          pull_requests: [],
          head_branch: "feature/shared-head",
          head_repository: { full_name: REPO },
          display_title: "Web preview #13",
        },
      ],
    });

    const { result, writes } = await sync(harness, {
      ...BASE_ENV,
      PR_NUMBER: "12",
    });

    expect(writes).toHaveLength(1);
    expect(result).toEqual({ written: true, status: "current", id: 500 });
    expect(harness.bodyOf(writes[0])).toContain(
      `**Current.** The preview serves commit \`${SHA}\`.`,
    );
  });

  it("writes Removed for a closed PR when a newer other-PR build run shares its head", async () => {
    const harness = createSim({
      prNumber: 12,
      prState: "closed",
      runs: [
        oneRun([green(REMOVE)], 200, "Web preview #12")[0]!,
        {
          id: 300,
          head_sha: SHA,
          jobs: [green(BUILD), green(DEPLOY)],
          event: "pull_request",
          pull_requests: [],
          head_branch: "feature/shared-head",
          head_repository: { full_name: REPO },
          display_title: "Web preview #13",
        },
      ],
    });

    const { result, writes } = await sync(harness, {
      ...BASE_ENV,
      PR_NUMBER: "12",
    });

    expect(writes).toHaveLength(1);
    expect(result).toEqual({ written: true, status: "removed", id: 500 });
    const body = harness.bodyOf(writes[0]);
    expect(body).toContain(
      "**Removed.** The pull request is closed and preview pr-12 was deleted.",
    );
    expect(body).not.toContain("**Closed.**");
  });
});

describe("the re-read before the write", () => {
  it("writes nothing when the head moved between the observation and the write", async () => {
    const harness = createSim({
      runs: oneRun([green(BUILD), green(DEPLOY)]),
    });
    harness.sim.onPull = (count) => {
      if (count === 2) {
        harness.sim.headSha = OLD_SHA;
      }
    };

    const { result, writes, out } = await sync(harness, hintEnv());

    expect(harness.sim.pulls).toBe(2);
    expect(writes).toHaveLength(0);
    expect(result).toEqual({ written: false, status: "current" });
    expect(out).toContain(
      "pr-comment: pull request changed while writing; leaving the comment to the next job",
    );
  });

  it("writes nothing when the PR was closed between the observation and the write", async () => {
    const harness = createSim({ runs: oneRun([green(BUILD), green(DEPLOY)]) });
    harness.sim.onPull = (count) => {
      if (count === 2) {
        harness.sim.prState = "closed";
      }
    };

    const { writes, out } = await sync(harness, hintEnv());

    expect(writes).toHaveLength(0);
    expect(harness.sim.comments).toHaveLength(0);
    expect(out).toContain("pull request changed while writing");
  });
});

describe("security and failure modes", () => {
  it("never prints the token or a secret env value, and never puts them in a request body", async () => {
    const harness = createSim({
      runs: oneRun([green(BUILD), green(DEPLOY)]),
    });

    await main(
      ["sync"],
      { ...hintEnv(), SOME_SECRET: SECRET },
      { fetch: harness.fetchFn },
    );

    const printed = stdout.join("") + stderr.join("");
    expect(printed).not.toContain(TOKEN);
    expect(printed).not.toContain(SECRET);
    for (const call of harness.calls) {
      const body = JSON.stringify(call.body ?? null);
      expect(body).not.toContain(TOKEN);
      expect(body).not.toContain(SECRET);
    }
    expect(
      harness.calls.find((call) => isApiUrl(call.url))?.init.headers
        ?.Authorization,
    ).toBe(`Bearer ${TOKEN}`);
  });

  it("throws for a GITHUB_SERVER_URL other than https://github.com", async () => {
    const fetchFn = vi.fn();
    let message = "";
    try {
      await main(
        ["sync"],
        { ...BASE_ENV, GITHUB_SERVER_URL: "https://ghe.example.com" },
        { fetch: fetchFn },
      );
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toMatch(/GITHUB_SERVER_URL/);
    expect(message).not.toContain("ghe.example.com");
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it.each([
    ["a non-200 answer", jsonResponse(500, { message: "boom" })],
    ["an unreadable answer", textResponse(200, "not json")],
    [
      "a state neither open nor closed",
      jsonResponse(200, { state: "weird", head: { sha: SHA } }),
    ],
    ["a missing head", jsonResponse(200, { state: "open" })],
    [
      "a head that is not a commit SHA",
      jsonResponse(200, { state: "open", head: { sha: "abc" } }),
    ],
    [
      "a missing head ref",
      jsonResponse(200, { state: "open", head: { sha: SHA } }),
    ],
    [
      "a missing head repository",
      jsonResponse(200, {
        state: "open",
        head: { sha: SHA, ref: "feature/shared-head", repo: null },
      }),
    ],
  ])("throws when the PR read returns %s", async (_label, response) => {
    const harness = createSim({
      runs: oneRun([queued(BUILD)]),
      respond: (url) => (url.endsWith("/pulls/12") ? response : undefined),
    });

    await expect(
      main(["sync"], hintEnv(), { fetch: harness.fetchFn }),
    ).rejects.toThrow(/could not verify pull request #12 state/);
  });

  it("throws when the PR read cannot reach GitHub", async () => {
    const harness = createSim({
      respond: (url) => {
        if (url.endsWith("/pulls/12")) {
          throw new Error("network down");
        }
        return undefined;
      },
    });

    await expect(
      main(["sync"], hintEnv(), { fetch: harness.fetchFn }),
    ).rejects.toThrow(/could not verify pull request #12 state.*network down/);
  });

  it.each([
    ["a non-200 answer", jsonResponse(500, { message: "boom" })],
    ["an unreadable answer", textResponse(200, "not json")],
    ["a missing run list", jsonResponse(200, { workflow_runs: "nope" })],
  ])("throws when the web preview runs return %s", async (_label, response) => {
    const harness = createSim({
      runs: oneRun([queued(BUILD)]),
      respond: (url) =>
        url.includes("/actions/workflows/web-preview.yml/runs")
          ? response
          : undefined,
    });

    await expect(
      main(["sync"], hintEnv(), { fetch: harness.fetchFn }),
    ).rejects.toThrow(/web preview runs/);
  });

  it("throws when the run's jobs cannot be read", async () => {
    const harness = createSim({
      runs: oneRun([green(BUILD), green(DEPLOY)]),
      respond: (url) =>
        url.includes("/jobs?") ? jsonResponse(500, {}) : undefined,
    });

    await expect(
      main(["sync"], hintEnv(), { fetch: harness.fetchFn }),
    ).rejects.toThrow(/could not read the jobs of run 200/);
  });

  it("throws when the create answer is not 201", async () => {
    const harness = createSim({
      runs: oneRun([green(BUILD), green(DEPLOY)]),
      respond: (url, init) =>
        init.method === "POST" && url.endsWith("/issues/12/comments")
          ? jsonResponse(200, { id: 5 })
          : undefined,
    });

    await expect(
      main(["sync"], hintEnv(), { fetch: harness.fetchFn }),
    ).rejects.toThrow(/returned 200, expected 201/);
  });

  it("throws when the update answer is not 200", async () => {
    const harness = createSim({
      runs: oneRun([queued(BUILD)]),
      comments: [botComment(7, storedBody(null))],
      respond: (url, init) =>
        init.method === "PATCH" ? jsonResponse(201, { id: 7 }) : undefined,
    });

    await expect(
      main(["sync"], hintEnv(), { fetch: harness.fetchFn }),
    ).rejects.toThrow(/returned 201, expected 200/);
  });

  it.each([
    [[]],
    [["pending"]],
    [["result"]],
    [["closed"]],
    [["sync", "x"]],
    [["SYNC"]],
    [[""]],
  ])("rejects argv %j as a usage error before any fetch", async (argv) => {
    const fetchFn = vi.fn();
    await expect(
      main(argv as string[], BASE_ENV, { fetch: fetchFn }),
    ).rejects.toThrow(/usage: pr-comment\.mjs sync/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it.each(["0", "12a", "../12", ""])(
    "rejects PR_NUMBER %j before any fetch",
    async (value) => {
      const fetchFn = vi.fn();
      await expect(
        main(["sync"], { ...BASE_ENV, PR_NUMBER: value }, { fetch: fetchFn }),
      ).rejects.toThrow(/PR_NUMBER/);
      expect(fetchFn).not.toHaveBeenCalled();
    },
  );

  it("rejects a bad GITHUB_RUN_ID or a missing GITHUB_TOKEN before any fetch", async () => {
    const fetchFn = vi.fn();
    await expect(
      main(["sync"], { ...BASE_ENV, GITHUB_RUN_ID: "12a" }, { fetch: fetchFn }),
    ).rejects.toThrow(/GITHUB_RUN_ID must be digits/);
    await expect(
      main(["sync"], { ...BASE_ENV, GITHUB_TOKEN: "" }, { fetch: fetchFn }),
    ).rejects.toThrow(/GITHUB_TOKEN is not set/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it.each(["", "UPPER", "a.b", "-x", "x/../y"])(
    "rejects PREVIEW_SUBDOMAIN %j without exposing the value",
    async (value) => {
      const fetchFn = vi.fn();
      let message = "";
      try {
        await main(
          ["sync"],
          { ...BASE_ENV, PREVIEW_SUBDOMAIN: value },
          { fetch: fetchFn },
        );
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toMatch(/PREVIEW_SUBDOMAIN/);
      if (value !== "") {
        expect(message).not.toContain(value);
      }
      expect(fetchFn).not.toHaveBeenCalled();
    },
  );

  it("requires PREVIEW_SUBDOMAIN before making any request", async () => {
    const env = { ...BASE_ENV };
    delete env.PREVIEW_SUBDOMAIN;
    const fetchFn = vi.fn();

    await expect(main(["sync"], env, { fetch: fetchFn })).rejects.toThrow(
      /PREVIEW_SUBDOMAIN is not set/,
    );
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("readServedCommit", () => {
  it("reads the served commit uncached and without following redirects", async () => {
    const harness = createSim({ served: new Map([[URL, SHA]]) });

    await expect(readServedCommit(URL, harness.fetchFn)).resolves.toBe(SHA);

    expect(harness.calls).toHaveLength(1);
    expect(harness.calls[0]?.url).toBe(`${URL}/live-commit.json`);
    expect(harness.calls[0]?.init.headers?.["Cache-Control"]).toBe("no-store");
    expect(harness.calls[0]?.init.redirect).toBe("manual");
    expect(harness.calls[0]?.init.signal).toBeInstanceOf(AbortSignal);
  });

  it("returns null when live-commit.json is not there", async () => {
    const harness = createSim({ served: new Map() });

    await expect(readServedCommit(URL, harness.fetchFn)).resolves.toBeNull();
  });

  it("returns null on a redirect instead of following it", async () => {
    const harness = createSim({
      served: new Map(),
      respond: (url) =>
        url.endsWith("/live-commit.json") ? textResponse(301, "") : undefined,
    });

    await expect(readServedCommit(URL, harness.fetchFn)).resolves.toBeNull();
    expect(harness.calls).toHaveLength(1);
  });

  it("returns null for a non-JSON body", async () => {
    const harness = createSim({
      served: new Map(),
      respond: (url) =>
        url.endsWith("/live-commit.json")
          ? textResponse(200, "not json")
          : undefined,
    });

    await expect(readServedCommit(URL, harness.fetchFn)).resolves.toBeNull();
  });

  it.each([
    ["an uppercase commit", SHA.toUpperCase()],
    ["a short commit", SHA.slice(0, 7)],
    ["a non-string commit", 42],
    ["a missing commit", undefined],
  ])("returns null for %s", async (_label, commit) => {
    const harness = createSim({
      served: new Map(),
      respond: (url) =>
        url.endsWith("/live-commit.json")
          ? jsonResponse(200, commit === undefined ? {} : { commit })
          : undefined,
    });

    await expect(readServedCommit(URL, harness.fetchFn)).resolves.toBeNull();
  });

  it("returns null when the fetch throws", async () => {
    const harness = createSim({
      served: new Map(),
      respond: (url) => {
        if (url.endsWith("/live-commit.json")) {
          throw new Error("network down");
        }
        return undefined;
      },
    });

    await expect(readServedCommit(URL, harness.fetchFn)).resolves.toBeNull();
  });
});

describe("findTestReport", () => {
  const CI_PATH = ".github/workflows/ci.yml";
  const PR_SCOPE = {
    number: 12,
    headRef: "feature/shared-head",
    headRepoFullName: REPO,
  };
  const runsUrl = `${API}/repos/${REPO}/actions/runs?head_sha=${SHA}&per_page=100`;
  const artifactsUrl = (runId: number) =>
    `${API}/repos/${REPO}/actions/runs/${runId}/artifacts?per_page=100`;
  const ciRun = (id: number, over: Partial<SimCiRun> = {}): SimCiRun => ({
    id,
    head_sha: SHA,
    path: CI_PATH,
    ...over,
  });
  const artifact = (
    id: number,
    attempt: number,
    over: Partial<SimArtifact> = {},
  ): SimArtifact => ({
    id,
    name: `test-report-${SHA}-${attempt}`,
    expired: false,
    ...over,
  });

  it("returns the highest attempt of the newest ci.yml run for this sha", async () => {
    const harness = createSim({
      ciRuns: [
        ciRun(10),
        ciRun(30, { path: ".github/workflows/other.yml" }),
        ciRun(20),
      ],
      artifacts: new Map([
        [
          20,
          [artifact(6, 3), artifact(5, 1), artifact(7, 2, { expired: true })],
        ],
        [10, [artifact(8, 9)]],
      ]),
    });

    await expect(
      findTestReport(REPO, TOKEN, SHA, harness.fetchFn, PR_SCOPE),
    ).resolves.toEqual({
      name: `test-report-${SHA}-3`,
      url: `https://github.com/${REPO}/actions/runs/20/artifacts/6`,
    });
    // The older run is never read once the newest one has a report.
    expect(harness.calls.map((call) => call.url)).toEqual([
      runsUrl,
      artifactsUrl(20),
    ]);
  });

  it("falls through to an older run when the newest has no matching artifact", async () => {
    const harness = createSim({
      ciRuns: [ciRun(20), ciRun(10)],
      artifacts: new Map([
        [20, []],
        [10, [artifact(8, 2)]],
      ]),
    });

    await expect(
      findTestReport(REPO, TOKEN, SHA, harness.fetchFn, PR_SCOPE),
    ).resolves.toEqual({
      name: `test-report-${SHA}-2`,
      url: `https://github.com/${REPO}/actions/runs/10/artifacts/8`,
    });
  });

  it("ignores runs for another head, other workflows and names that are not test-report-<40 hex>-<attempt>", async () => {
    const harness = createSim({
      ciRuns: [
        ciRun(20, { head_sha: OLD_SHA }),
        ciRun(21, { path: ".github/workflows/web-preview.yml" }),
        ciRun(22),
      ],
      artifacts: new Map([
        [
          22,
          [
            {
              id: 1,
              name: `test-report-${OLD_SHA.slice(0, 39)}-2`,
              expired: false,
            },
            { id: 2, name: "web-preview-dist", expired: false },
            { id: 3, name: `test-report-${SHA}-x`, expired: false },
          ],
        ],
      ]),
    });

    await expect(
      findTestReport(REPO, TOKEN, SHA, harness.fetchFn, PR_SCOPE),
    ).resolves.toBeNull();
  });

  it("finds the report named by the merge commit in the run for this head", async () => {
    // ci.yml names the artifact with github.sha, which on pull_request is
    // the merge commit, not the PR head the run is filtered by.
    const MERGE_SHA = "c1e057f106f349831997385e07db05445e4a1b28";
    const harness = createSim({
      ciRuns: [ciRun(22)],
      artifacts: new Map([
        [22, [{ id: 9, name: `test-report-${MERGE_SHA}-1`, expired: false }]],
      ]),
    });

    await expect(
      findTestReport(REPO, TOKEN, SHA, harness.fetchFn, PR_SCOPE),
    ).resolves.toEqual({
      name: `test-report-${MERGE_SHA}-1`,
      url: `https://github.com/${REPO}/actions/runs/22/artifacts/9`,
    });
  });

  it("ignores runs whose pull_requests is not exactly this PR, even when branch and repository match", async () => {
    const matching = {
      head_branch: "feature/shared-head",
      head_repository: { full_name: REPO },
    };
    const ignored = [
      ciRun(20, { pull_requests: [], ...matching }),
      ciRun(30, { pull_requests: [{ number: 13 }], ...matching }),
      ciRun(40, {
        event: "push",
        pull_requests: [{ number: 12 }],
        ...matching,
      }),
      ciRun(50, { pull_requests: undefined, ...matching }),
      ciRun(60, {
        pull_requests: [{ number: 12 }, { number: 13 }],
        ...matching,
      }),
    ];
    const artifacts = new Map<number, SimArtifact[]>([
      [20, [artifact(1, 1)]],
      [30, [artifact(2, 9)]],
      [40, [artifact(3, 8)]],
      [50, [artifact(4, 7)]],
      [60, [artifact(5, 6)]],
    ]);
    const harness = createSim({ ciRuns: ignored, artifacts });

    await expect(
      findTestReport(REPO, TOKEN, SHA, harness.fetchFn, PR_SCOPE),
    ).resolves.toBeNull();

    const olderArtifacts = new Map<number, SimArtifact[]>(artifacts);
    olderArtifacts.set(10, [artifact(8, 2)]);
    const older = createSim({
      ciRuns: [
        ...ignored,
        ciRun(10, { pull_requests: [{ number: 12 }], ...matching }),
      ],
      artifacts: olderArtifacts,
    });

    await expect(
      findTestReport(REPO, TOKEN, SHA, older.fetchFn, PR_SCOPE),
    ).resolves.toEqual({
      name: `test-report-${SHA}-2`,
      url: `https://github.com/${REPO}/actions/runs/10/artifacts/8`,
    });
  });

  it("returns null when a fetch fails", async () => {
    const harness = createSim({
      respond: (url) => {
        if (url === runsUrl) {
          throw new Error("network down");
        }
        return undefined;
      },
    });

    await expect(
      findTestReport(REPO, TOKEN, SHA, harness.fetchFn, PR_SCOPE),
    ).resolves.toBeNull();
  });

  it("returns null when an answer is unreadable", async () => {
    const harness = createSim({
      respond: (url) =>
        url === runsUrl ? textResponse(200, "not json") : undefined,
    });

    await expect(
      findTestReport(REPO, TOKEN, SHA, harness.fetchFn, PR_SCOPE),
    ).resolves.toBeNull();
  });
});
