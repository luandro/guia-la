import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as prComment from "./pr-comment.mjs";
import {
  MARKER,
  findTestReport,
  main,
  parseState,
  renderComment,
} from "./pr-comment.mjs";

/**
 * Sticky web-preview PR comment (Phase 04, PR 04-3).
 *
 * One comment per PR, edited in place. The state line at the end records the
 * last preview a deploy proved live, so an updating or stale body can never
 * present an older preview as current. The tool runs through an injected
 * fetch: no test touches the network.
 */

const SHA = "0123456789abcdef0123456789abcdef01234567";
const OLD_SHA = "fedcba9876543210fedcba9876543210fedcba98";
const OBSERVED_SHA = "1111111111111111111111111111111111111111";
const URL = "https://pr-12.guia-la-preview.workers.dev";
const OLD_URL = "https://pr-11.guia-la-preview.workers.dev";
const REPO = "owner/guia.la";
const TOKEN = "test-token-value-not-real";
const SECRET = "dummy-secret-value-not-real";
const RUN_ID = "123456789";
const API = "https://api.github.com";
const RUN_URL = `https://github.com/${REPO}/actions/runs/${RUN_ID}`;
const ARTIFACT_URL = `https://github.com/${REPO}/actions/runs/20/artifacts/6`;

const pullUrl = `${API}/repos/${REPO}/pulls/12`;
const commentsUrl = (page = 1) =>
  `${API}/repos/${REPO}/issues/12/comments?per_page=100&page=${page}`;
const createCommentUrl = `${API}/repos/${REPO}/issues/12/comments`;
const commentUrl = (id: number) => `${API}/repos/${REPO}/issues/comments/${id}`;
const runsUrl = (sha = SHA) =>
  `${API}/repos/${REPO}/actions/runs?head_sha=${sha}&per_page=100`;
const artifactsUrl = (runId: number) =>
  `${API}/repos/${REPO}/actions/runs/${runId}/artifacts?per_page=100`;
const liveCommitUrl = (url = OLD_URL) => `${url}/live-commit.json`;

const BASE_ENV: Record<string, string> = {
  PR_NUMBER: "12",
  GITHUB_REPOSITORY: REPO,
  GITHUB_TOKEN: TOKEN,
  GITHUB_SERVER_URL: "https://github.com",
  GITHUB_RUN_ID: RUN_ID,
  HEAD_SHA: SHA,
};
const CLOSED_ENV: Record<string, string> = {
  PR_NUMBER: "12",
  GITHUB_REPOSITORY: REPO,
  GITHUB_TOKEN: TOKEN,
  GITHUB_SERVER_URL: "https://github.com",
  GITHUB_RUN_ID: RUN_ID,
};
const RESULT_ENV: Record<string, string> = {
  ...BASE_ENV,
  BUILD_RESULT: "success",
  DEPLOY_RESULT: "success",
  DEPLOYED_URL: URL,
};

interface BrowserState {
  url: string;
  commit: string;
}

/** The comment's state line, built independently of the implementation. */
function stateLineOf(state: BrowserState | null): string {
  return state === null
    ? "<!-- web-preview-state: null -->"
    : `<!-- web-preview-state: ${JSON.stringify(state)} -->`;
}

/** A raw state line, for tampered fixtures. */
function rawStateLine(raw: string): string {
  return `<!-- web-preview-state: ${raw} -->`;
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

interface FetchCall {
  url: string;
  method: string;
  body: unknown;
  init: FetchInit;
}

type Handler = (url: string, init: FetchInit) => FakeResponse | undefined;

/** Route one URL matcher to one answer; unmatched URLs fall through. */
function on(
  match: string | RegExp | ((url: string) => boolean),
  response: FakeResponse | ((url: string) => FakeResponse),
): Handler {
  return (url) => {
    const hit =
      typeof match === "string"
        ? url === match
        : match instanceof RegExp
          ? match.test(url)
          : match(url);
    if (!hit) {
      return undefined;
    }
    return typeof response === "function" ? response(url) : response;
  };
}

function fakeFetch(...handlers: Handler[]) {
  const calls: FetchCall[] = [];
  const fetchFn = async (url: string, init: FetchInit = {}) => {
    calls.push({
      url,
      method: init.method ?? "GET",
      body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
      init,
    });
    for (const handler of handlers) {
      const response = handler(url, init);
      if (response !== undefined) {
        return response;
      }
    }
    // The comment job reads this file for every known preview; a test that
    // cares about its answer routes it explicitly before this default.
    if (url.endsWith("/live-commit.json")) {
      return jsonResponse(200, { commit: OLD_SHA });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  return { calls, fetchFn };
}

const prOpen = (sha = SHA) =>
  jsonResponse(200, { state: "open", head: { sha } });
const prClosed = () =>
  jsonResponse(200, { state: "closed", head: { sha: SHA } });
const noTestReport = () =>
  on(runsUrl(), jsonResponse(200, { workflow_runs: [] }));

function writes(calls: FetchCall[]): FetchCall[] {
  return calls.filter(
    (call) => call.method === "POST" || call.method === "PATCH",
  );
}

/** The body field of a comment write call. */
function bodyOf(call: FetchCall | undefined): string {
  const payload = call?.body as { body?: unknown } | undefined;
  return typeof payload?.body === "string" ? payload.body : "";
}

function lastLine(body: string): string {
  return body.trimEnd().split("\n").at(-1) ?? "";
}

const stdout: string[] = [];
const stderr: string[] = [];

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

describe("parseState", () => {
  it("reads the url and commit of a valid state line", () => {
    expect(parseState(storedBody({ url: URL, commit: SHA }))).toEqual({
      url: URL,
      commit: SHA,
    });
  });

  it.each([
    ["a null state", storedBody(null)],
    ["no state line at all", `${MARKER}\n### Web preview for #12`],
    ["invalid JSON", rawStateLine("{nope")],
    [
      "a url on another host",
      rawStateLine(
        JSON.stringify({ url: "https://evil.example.com", commit: SHA }),
      ),
    ],
    [
      "a preview url with a path",
      rawStateLine(JSON.stringify({ url: `${URL}/places`, commit: SHA })),
    ],
    [
      "a short commit",
      rawStateLine(JSON.stringify({ url: URL, commit: "abc123" })),
    ],
    [
      "an uppercase commit",
      rawStateLine(JSON.stringify({ url: URL, commit: SHA.toUpperCase() })),
    ],
    ["a missing url", rawStateLine(JSON.stringify({ commit: SHA }))],
    [
      "an extra key",
      rawStateLine(JSON.stringify({ url: URL, commit: SHA, extra: true })),
    ],
    ["a non-object", rawStateLine('"hello"')],
    ["an array", rawStateLine(`["${URL}","${SHA}"]`)],
  ])("treats %s as no state", (_label, body) => {
    expect(parseState(body)).toBeNull();
  });

  it("decides on the last line: a trailing tampered state wins", () => {
    const body = [
      storedBody({ url: URL, commit: SHA }),
      rawStateLine("null"),
    ].join("\n");
    expect(parseState(body)).toBeNull();
  });

  it("ignores an earlier tampered line when the last line is valid", () => {
    const body = [
      rawStateLine("{nope"),
      storedBody({ url: URL, commit: SHA }),
    ].join("\n");
    expect(parseState(body)).toEqual({ url: URL, commit: SHA });
  });
});

describe("renderComment", () => {
  const base = {
    prNumber: 12,
    runUrl: RUN_URL,
    exportArtifactUrl: ARTIFACT_URL,
    testReport: {
      name: `test-report-${SHA}-2`,
      url: `https://github.com/${REPO}/actions/runs/20/artifacts/8`,
    },
  };

  it("renders a current body with the served URL, SHA, links and state", () => {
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
    expect(body).toContain(`- Workflow run: ${RUN_URL}`);
    expect(body).toContain(`- Web export artifact: ${ARTIFACT_URL}`);
    expect(body).toContain(
      `- Test report: [test-report-${SHA}-2](https://github.com/${REPO}/actions/runs/20/artifacts/8)`,
    );
    expect(body).toContain("Known limitations:");
    expect(lastLine(body)).toBe(stateLineOf({ url: URL, commit: SHA }));
  });

  it("renders an updating body that names the older preview, never as current", () => {
    const body = renderComment({
      ...base,
      status: "updating",
      headSha: SHA,
      state: { url: OLD_URL, commit: OLD_SHA },
    });

    expect(body).toContain(`**Updating to \`${SHA}\`.**`);
    expect(body).toContain(
      `The preview at ${OLD_URL} still serves the older commit \`${OLD_SHA}\`; it is not this pull request's head.`,
    );
    expect(body).not.toContain("Current.");
    expect(body).not.toContain(`serves commit \`${SHA}\``);
    expect(lastLine(body)).toBe(stateLineOf({ url: OLD_URL, commit: OLD_SHA }));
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
    expect(body).not.toContain("No preview is online");
    expect(body).not.toContain("Current.");
    expect(lastLine(body)).toBe(stateLineOf(null));
  });

  it.each(["export", "deploy"])(
    "renders a stale body naming the failed %s stage and the older served SHA",
    (failedStage) => {
      const body = renderComment({
        ...base,
        status: "stale",
        headSha: SHA,
        state: { url: OLD_URL, commit: OLD_SHA },
        failedStage,
      });

      expect(body).toContain(
        `**Stale.** The ${failedStage} for commit \`${SHA}\` failed.`,
      );
      expect(body).toContain(
        `The preview at ${OLD_URL} still serves the older commit \`${OLD_SHA}\`; it is not this pull request's head.`,
      );
      expect(body).not.toContain("Current.");
      expect(body).not.toContain(`serves commit \`${SHA}\``);
      expect(lastLine(body)).toBe(
        stateLineOf({ url: OLD_URL, commit: OLD_SHA }),
      );
    },
  );

  it("renders a stale body with no preview online", () => {
    const body = renderComment({
      ...base,
      status: "stale",
      headSha: SHA,
      state: null,
      failedStage: "deploy",
    });

    expect(body).toContain(
      "No preview is recorded for this pull request; a deploy this comment did not record may still be online.",
    );
    expect(body).not.toContain("No preview is online");
  });

  it("renders a removed body with the run link, no preview URL and a null state", () => {
    const body = renderComment({
      prNumber: 12,
      runUrl: RUN_URL,
      status: "removed",
      state: null,
    });

    expect(body).toContain(
      "**Removed.** The pull request is closed and preview pr-12 was deleted.",
    );
    expect(body).toContain(`- Workflow run: ${RUN_URL}`);
    expect(body).not.toContain(URL);
    expect(body).not.toContain("Web export artifact:");
    expect(body).not.toContain("Test report:");
    expect(lastLine(body)).toBe(stateLineOf(null));
  });

  it("renders a removal-failed body naming the preview that may still serve", () => {
    const body = renderComment({
      prNumber: 12,
      runUrl: RUN_URL,
      status: "remove-failed",
      state: { url: OLD_URL, commit: OLD_SHA },
    });

    expect(body).toContain(
      `**Removal failed.** The pull request is closed; the preview at ${OLD_URL} may still serve \`${OLD_SHA}\` and is not current.`,
    );
    expect(lastLine(body)).toBe(stateLineOf({ url: OLD_URL, commit: OLD_SHA }));
  });

  it("renders a removal-failed body with no known state", () => {
    const body = renderComment({
      prNumber: 12,
      runUrl: RUN_URL,
      status: "remove-failed",
      state: null,
    });

    expect(body).toContain(
      "preview pr-12 may still be online and is not current.",
    );
  });
});

describe("main", () => {
  const botComment = (id: number, state: BrowserState | null) => ({
    id,
    body: storedBody(state),
    user: { login: "github-actions[bot]", type: "Bot" },
  });

  it("creates the sticky comment in the updating status when none exists", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(commentsUrl(1), jsonResponse(200, [])),
      noTestReport(),
      on(createCommentUrl, jsonResponse(201, { id: 5 })),
    );

    await main(["pending"], BASE_ENV, { fetch: fetchFn });

    const [write] = writes(calls);
    expect(write?.method).toBe("POST");
    expect(write?.url).toBe(createCommentUrl);
    const body = bodyOf(write);
    expect(body.split("\n")[0]).toBe(MARKER);
    expect(body).toContain("### Web preview for #12");
    expect(body).toContain(`**Updating to \`${SHA}\`.**`);
    expect(body).toContain(
      "No preview is recorded for this pull request; a deploy this comment did not record may still be online.",
    );
    expect(body).not.toContain("No preview is online");
    expect(body).not.toContain("**Current.**");
    expect(lastLine(body)).toBe(stateLineOf(null));
    expect(stdout.join("")).toContain(
      "pr-comment: created comment 5 (updating)",
    );
    for (const call of calls) {
      expect(call.init.headers?.Authorization).toBe(`Bearer ${TOKEN}`);
      expect(call.init.headers?.Accept).toBe("application/vnd.github+json");
      expect(call.init.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("edits the existing comment in place and keeps its state while updating", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(
        commentsUrl(1),
        jsonResponse(200, [botComment(7, { url: OLD_URL, commit: OLD_SHA })]),
      ),
      noTestReport(),
      on(commentUrl(7), jsonResponse(200, { id: 7 })),
    );

    await main(["pending"], BASE_ENV, { fetch: fetchFn });

    const [write] = writes(calls);
    expect(write?.method).toBe("PATCH");
    expect(write?.url).toBe(commentUrl(7));
    const body = bodyOf(write);
    expect(body).toContain(
      `The preview at ${OLD_URL} still serves the older commit \`${OLD_SHA}\`; it is not this pull request's head.`,
    );
    expect(lastLine(body)).toBe(stateLineOf({ url: OLD_URL, commit: OLD_SHA }));
    expect(stdout.join("")).toContain(
      "pr-comment: updated comment 7 (updating)",
    );
  });

  it("marks the comment current after a successful build and deploy", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(commentsUrl(1), jsonResponse(200, [])),
      noTestReport(),
      on(createCommentUrl, jsonResponse(201, { id: 5 })),
    );

    await main(["result"], RESULT_ENV, { fetch: fetchFn });

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(
      `**Current.** The preview serves commit \`${SHA}\`.`,
    );
    expect(body).toContain(`Preview: ${URL}`);
    expect(lastLine(body)).toBe(stateLineOf({ url: URL, commit: SHA }));
    expect(stdout.join("")).toContain(
      "pr-comment: created comment 5 (current)",
    );
  });

  it("marks the comment stale after a failed deploy, naming both the failing and the served SHA", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(
        commentsUrl(1),
        jsonResponse(200, [botComment(7, { url: OLD_URL, commit: OLD_SHA })]),
      ),
      noTestReport(),
      on(commentUrl(7), jsonResponse(200, { id: 7 })),
    );

    await main(
      ["result"],
      { ...RESULT_ENV, DEPLOY_RESULT: "failure" },
      { fetch: fetchFn },
    );

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(
      `**Stale.** The deploy for commit \`${SHA}\` failed.`,
    );
    expect(body).toContain(`\`${OLD_SHA}\``);
    expect(body).toContain(`The preview at ${OLD_URL}`);
    expect(body).not.toContain("Current.");
    expect(lastLine(body)).toBe(stateLineOf({ url: OLD_URL, commit: OLD_SHA }));
  });

  it("marks the comment stale in the export stage after a failed build", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(commentsUrl(1), jsonResponse(200, [])),
      noTestReport(),
      on(createCommentUrl, jsonResponse(201, { id: 5 })),
    );

    await main(
      ["result"],
      { ...RESULT_ENV, BUILD_RESULT: "failure", DEPLOY_RESULT: "skipped" },
      { fetch: fetchFn },
    );

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(
      `**Stale.** The export for commit \`${SHA}\` failed.`,
    );
    expect(body).toContain(
      "No preview is recorded for this pull request; a deploy this comment did not record may still be online.",
    );
    expect(body).not.toContain("No preview is online");
  });

  it.each(["", "https://evil.example.com", `${URL}/places`])(
    "treats DEPLOYED_URL %j after success as a deploy failure",
    async (previewUrl) => {
      const { calls, fetchFn } = fakeFetch(
        on(pullUrl, prOpen()),
        on(
          commentsUrl(1),
          jsonResponse(200, [botComment(7, { url: OLD_URL, commit: OLD_SHA })]),
        ),
        noTestReport(),
        on(commentUrl(7), jsonResponse(200, { id: 7 })),
      );

      await main(
        ["result"],
        { ...RESULT_ENV, DEPLOYED_URL: previewUrl },
        { fetch: fetchFn },
      );

      const body = bodyOf(writes(calls)[0]);
      expect(body).toContain(
        `**Stale.** The deploy for commit \`${SHA}\` failed.`,
      );
      expect(lastLine(body)).toBe(
        stateLineOf({ url: OLD_URL, commit: OLD_SHA }),
      );
    },
  );

  it.each([
    [
      "another repository",
      "https://github.com/other/repo/actions/runs/20/artifacts/6",
    ],
    ["a query string", `${ARTIFACT_URL}?x=1`],
    ["not an artifact URL", "https://example.com/report"],
    ["empty", ""],
  ])("omits an EXPORT_ARTIFACT_URL with %s", async (_label, value) => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(commentsUrl(1), jsonResponse(200, [])),
      noTestReport(),
      on(createCommentUrl, jsonResponse(201, { id: 5 })),
    );

    await main(
      ["result"],
      { ...RESULT_ENV, EXPORT_ARTIFACT_URL: value },
      { fetch: fetchFn },
    );

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain("- Web export artifact: none for this run");
  });

  it("includes a valid EXPORT_ARTIFACT_URL", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(commentsUrl(1), jsonResponse(200, [])),
      noTestReport(),
      on(createCommentUrl, jsonResponse(201, { id: 5 })),
    );

    await main(
      ["result"],
      { ...RESULT_ENV, EXPORT_ARTIFACT_URL: ARTIFACT_URL },
      { fetch: fetchFn },
    );

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(`- Web export artifact: ${ARTIFACT_URL}`);
  });

  it("marks the comment removed and clears the state when the PR closed and the delete succeeded", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prClosed()),
      on(
        commentsUrl(1),
        jsonResponse(200, [botComment(7, { url: OLD_URL, commit: OLD_SHA })]),
      ),
      on(commentUrl(7), jsonResponse(200, { id: 7 })),
    );

    await main(
      ["closed"],
      { ...CLOSED_ENV, REMOVE_RESULT: "success" },
      { fetch: fetchFn },
    );

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(
      "**Removed.** The pull request is closed and preview pr-12 was deleted.",
    );
    expect(lastLine(body)).toBe(stateLineOf(null));
    expect(
      calls.some((call) =>
        call.url.startsWith(`${API}/repos/${REPO}/actions/runs`),
      ),
    ).toBe(false);
  });

  it("marks the comment removal failed and keeps the state when the delete failed", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prClosed()),
      on(
        commentsUrl(1),
        jsonResponse(200, [botComment(7, { url: OLD_URL, commit: OLD_SHA })]),
      ),
      on(commentUrl(7), jsonResponse(200, { id: 7 })),
    );

    await main(
      ["closed"],
      { ...CLOSED_ENV, REMOVE_RESULT: "failure" },
      { fetch: fetchFn },
    );

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(
      `**Removal failed.** The pull request is closed; the preview at ${OLD_URL} may still serve \`${OLD_SHA}\` and is not current.`,
    );
    expect(lastLine(body)).toBe(stateLineOf({ url: OLD_URL, commit: OLD_SHA }));
  });

  it("marks the comment removal failed with no known state", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prClosed()),
      on(commentsUrl(1), jsonResponse(200, [])),
      on(createCommentUrl, jsonResponse(201, { id: 5 })),
    );

    await main(
      ["closed"],
      { ...CLOSED_ENV, REMOVE_RESULT: "failure" },
      { fetch: fetchFn },
    );

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(
      "preview pr-12 may still be online and is not current.",
    );
    expect(lastLine(body)).toBe(stateLineOf(null));
  });

  it.each([
    ["pending, head moved", "pending", BASE_ENV, prOpen(OLD_SHA)],
    ["pending, PR closed", "pending", BASE_ENV, prClosed()],
    ["result, PR closed", "result", RESULT_ENV, prClosed()],
    [
      "closed, PR open",
      "closed",
      { ...CLOSED_ENV, REMOVE_RESULT: "success" },
      prOpen(),
    ],
  ])(
    "writes nothing for an obsolete run (%s)",
    async (_label, mode, env, response) => {
      const { calls, fetchFn } = fakeFetch(
        on(pullUrl, response),
        on(commentsUrl(1), jsonResponse(200, [])),
      );

      await main([mode], env, { fetch: fetchFn });

      expect(writes(calls)).toHaveLength(0);
      expect(calls[0]?.url).toBe(pullUrl);
      // A closed PR is never recorded: exactly the one PR read.
      expect(calls).toHaveLength(1);
      expect(stdout.join("")).toContain(
        "pr-comment: obsolete run (pull request #12 is",
      );
      expect(stdout.join("")).toContain("leaving the comment to the newer run");
    },
  );

  it.each([
    [
      "build skipped",
      "result",
      { ...RESULT_ENV, BUILD_RESULT: "skipped", DEPLOY_RESULT: "skipped" },
    ],
    ["remove skipped", "closed", { ...CLOSED_ENV, REMOVE_RESULT: "skipped" }],
  ])("writes nothing when %s", async (_label, mode, env) => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, mode === "closed" ? prClosed() : prOpen()),
    );

    await main([mode], env, { fetch: fetchFn });

    expect(writes(calls)).toHaveLength(0);
    expect(calls).toHaveLength(1);
    expect(stdout.join("")).toContain(
      "pr-comment: run cancelled or skipped; comment unchanged",
    );
  });

  it("marks a cancelled build at the head as a stale export", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(commentsUrl(1), jsonResponse(200, [])),
      noTestReport(),
      on(createCommentUrl, jsonResponse(201, { id: 5 })),
    );

    await main(
      ["result"],
      { ...RESULT_ENV, BUILD_RESULT: "cancelled", DEPLOY_RESULT: "skipped" },
      { fetch: fetchFn },
    );

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(
      `**Stale.** The export for commit \`${SHA}\` was cancelled or timed out.`,
    );
    expect(body).not.toContain("failed.");
    expect(body).toContain(
      "No preview is recorded for this pull request; a deploy this comment did not record may still be online.",
    );
    expect(body).not.toContain("No preview is online");
    expect(lastLine(body)).toBe(stateLineOf(null));
  });

  it("marks a cancelled deploy at the head as a stale deploy", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(commentsUrl(1), jsonResponse(200, [])),
      noTestReport(),
      on(createCommentUrl, jsonResponse(201, { id: 5 })),
    );

    await main(
      ["result"],
      { ...RESULT_ENV, DEPLOY_RESULT: "cancelled" },
      { fetch: fetchFn },
    );

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(
      `**Stale.** The deploy for commit \`${SHA}\` was cancelled or timed out.`,
    );
    expect(body).not.toContain("failed.");
  });

  it("marks a cancelled remove as a removal failure", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prClosed()),
      on(commentsUrl(1), jsonResponse(200, [])),
      on(createCommentUrl, jsonResponse(201, { id: 5 })),
    );

    await main(
      ["closed"],
      { ...CLOSED_ENV, REMOVE_RESULT: "cancelled" },
      { fetch: fetchFn },
    );

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain("**Removal failed.**");
    expect(body).toContain(
      "preview pr-12 may still be online and is not current.",
    );
    expect(lastLine(body)).toBe(stateLineOf(null));
  });

  it("names the commit the preview really serves, not the one in the state line", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(
        commentsUrl(1),
        jsonResponse(200, [botComment(7, { url: OLD_URL, commit: OLD_SHA })]),
      ),
      noTestReport(),
      on(liveCommitUrl(), jsonResponse(200, { commit: OBSERVED_SHA })),
      on(commentUrl(7), jsonResponse(200, { id: 7 })),
    );

    await main(["pending"], BASE_ENV, { fetch: fetchFn });

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(
      `The preview at ${OLD_URL} still serves the older commit \`${OBSERVED_SHA}\`; it is not this pull request's head.`,
    );
    expect(body).not.toContain(OLD_SHA);
    expect(lastLine(body)).toBe(
      stateLineOf({ url: OLD_URL, commit: OBSERVED_SHA }),
    );
  });

  it("says the preview could not be read instead of naming a commit", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(
        commentsUrl(1),
        jsonResponse(200, [botComment(7, { url: OLD_URL, commit: OLD_SHA })]),
      ),
      noTestReport(),
      on(liveCommitUrl(), jsonResponse(404, { message: "Not Found" })),
      on(commentUrl(7), jsonResponse(200, { id: 7 })),
    );

    await main(["pending"], BASE_ENV, { fetch: fetchFn });

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(
      `The preview at ${OLD_URL} could not be read when this comment was written; it is not this pull request's head.`,
    );
    expect(body).not.toContain("still serves the older commit");
    // The unreadable preview keeps the state it had.
    expect(lastLine(body)).toBe(stateLineOf({ url: OLD_URL, commit: OLD_SHA }));
  });

  it("says an observed head preview came from an unconfirmed earlier deploy, never current", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(
        commentsUrl(1),
        jsonResponse(200, [botComment(7, { url: OLD_URL, commit: OLD_SHA })]),
      ),
      noTestReport(),
      on(liveCommitUrl(), jsonResponse(200, { commit: SHA })),
      on(commentUrl(7), jsonResponse(200, { id: 7 })),
    );

    await main(["pending"], BASE_ENV, { fetch: fetchFn });

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(
      `The preview at ${OLD_URL} serves \`${SHA}\`, this head, but this run did not confirm it.`,
    );
    expect(body).not.toContain("Current.");
    expect(lastLine(body)).toBe(stateLineOf({ url: OLD_URL, commit: SHA }));
  });

  it("uses the observed commit in a stale body too", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(
        commentsUrl(1),
        jsonResponse(200, [botComment(7, { url: OLD_URL, commit: OLD_SHA })]),
      ),
      noTestReport(),
      on(liveCommitUrl(), jsonResponse(200, { commit: OBSERVED_SHA })),
      on(commentUrl(7), jsonResponse(200, { id: 7 })),
    );

    await main(
      ["result"],
      { ...RESULT_ENV, DEPLOY_RESULT: "failure" },
      { fetch: fetchFn },
    );

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(
      `**Stale.** The deploy for commit \`${SHA}\` failed.`,
    );
    expect(body).toContain(
      `The preview at ${OLD_URL} still serves the older commit \`${OBSERVED_SHA}\`; it is not this pull request's head.`,
    );
    expect(lastLine(body)).toBe(
      stateLineOf({ url: OLD_URL, commit: OBSERVED_SHA }),
    );
  });

  it("names the observed commit in a removal-failed body", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prClosed()),
      on(
        commentsUrl(1),
        jsonResponse(200, [botComment(7, { url: OLD_URL, commit: OLD_SHA })]),
      ),
      on(liveCommitUrl(), jsonResponse(200, { commit: OBSERVED_SHA })),
      on(commentUrl(7), jsonResponse(200, { id: 7 })),
    );

    await main(
      ["closed"],
      { ...CLOSED_ENV, REMOVE_RESULT: "failure" },
      { fetch: fetchFn },
    );

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(
      `**Removal failed.** The pull request is closed; the preview at ${OLD_URL} may still serve \`${OBSERVED_SHA}\` and is not current.`,
    );
    expect(lastLine(body)).toBe(
      stateLineOf({ url: OLD_URL, commit: OBSERVED_SHA }),
    );
  });

  it("says a removal-failed preview could not be read", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prClosed()),
      on(
        commentsUrl(1),
        jsonResponse(200, [botComment(7, { url: OLD_URL, commit: OLD_SHA })]),
      ),
      on(liveCommitUrl(), () => {
        throw new Error("network down");
      }),
      on(commentUrl(7), jsonResponse(200, { id: 7 })),
    );

    await main(
      ["closed"],
      { ...CLOSED_ENV, REMOVE_RESULT: "failure" },
      { fetch: fetchFn },
    );

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(
      `**Removal failed.** The pull request is closed; the preview at ${OLD_URL} could not be read and may still be online; it is not current.`,
    );
    expect(lastLine(body)).toBe(stateLineOf({ url: OLD_URL, commit: OLD_SHA }));
  });

  it("records a successful obsolete run's deployed preview in the state line only", async () => {
    const original = storedBody({ url: OLD_URL, commit: OLD_SHA });
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen(OLD_SHA)),
      on(
        commentsUrl(1),
        jsonResponse(200, [
          {
            id: 7,
            body: original,
            user: { login: "github-actions[bot]", type: "Bot" },
          },
        ]),
      ),
      on(commentUrl(7), jsonResponse(200, { id: 7 })),
    );

    const result = await main(["result"], RESULT_ENV, { fetch: fetchFn });

    const [write] = writes(calls);
    expect(write?.method).toBe("PATCH");
    expect(write?.url).toBe(commentUrl(7));
    const before = original.split("\n");
    const after = bodyOf(write).split("\n");
    expect(after).toHaveLength(before.length);
    // Every other line is kept byte-for-byte.
    expect(after.slice(0, -1)).toEqual(before.slice(0, -1));
    expect(after.at(-1)).toBe(stateLineOf({ url: URL, commit: SHA }));
    expect(stdout.join("")).toContain(
      "pr-comment: obsolete run; recorded the deployed preview in the state line only",
    );
    expect(result).toEqual({ written: true, status: "state-only", id: 7 });
  });

  it("records nothing for a successful obsolete run once the PR is closed", async () => {
    const original = storedBody(null);
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prClosed()),
      on(
        commentsUrl(1),
        jsonResponse(200, [
          {
            id: 7,
            body: original,
            user: { login: "github-actions[bot]", type: "Bot" },
          },
        ]),
      ),
    );

    const result = await main(["result"], RESULT_ENV, { fetch: fetchFn });

    expect(writes(calls)).toHaveLength(0);
    expect(result).toEqual({ written: false });
  });

  it("writes nothing for a successful obsolete run with no sticky comment", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen(OLD_SHA)),
      on(commentsUrl(1), jsonResponse(200, [])),
    );

    const result = await main(["result"], RESULT_ENV, { fetch: fetchFn });

    expect(writes(calls)).toHaveLength(0);
    expect(result.written).toBe(false);
    expect(stdout.join("")).toContain("pr-comment: obsolete run");
  });

  it("writes nothing for an obsolete run whose deploy failed", async () => {
    const { calls, fetchFn } = fakeFetch(on(pullUrl, prOpen(OLD_SHA)));

    const result = await main(
      ["result"],
      { ...RESULT_ENV, DEPLOY_RESULT: "failure" },
      { fetch: fetchFn },
    );

    expect(writes(calls)).toHaveLength(0);
    expect(calls.map((call) => call.url)).toEqual([pullUrl]);
    expect(result.written).toBe(false);
  });

  it("edits the bot comment it finds on page 2 instead of creating a second one", async () => {
    const filler = Array.from({ length: 100 }, (_, index) => ({
      id: 1000 + index,
      body: "a comment",
      user: { login: "someone", type: "User" },
    }));
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(commentsUrl(1), jsonResponse(200, filler)),
      on(commentsUrl(2), jsonResponse(200, [botComment(7, null)])),
      noTestReport(),
      on(commentUrl(7), jsonResponse(200, { id: 7 })),
    );

    await main(["pending"], BASE_ENV, { fetch: fetchFn });

    const [write] = writes(calls);
    expect(write?.method).toBe("PATCH");
    expect(write?.url).toBe(commentUrl(7));
  });

  it("ignores a marker comment by a person and posts a new one", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(
        commentsUrl(1),
        jsonResponse(200, [
          {
            id: 7,
            body: storedBody({ url: OLD_URL, commit: OLD_SHA }),
            user: { login: "someone", type: "User" },
          },
        ]),
      ),
      noTestReport(),
      on(createCommentUrl, jsonResponse(201, { id: 5 })),
    );

    await main(["pending"], BASE_ENV, { fetch: fetchFn });

    const [write] = writes(calls);
    expect(write?.method).toBe("POST");
    const body = bodyOf(write);
    // Its state was never read: the new body knows no preview.
    expect(body).toContain(
      "No preview is recorded for this pull request; a deploy this comment did not record may still be online.",
    );
    expect(body).not.toContain("No preview is online");
    expect(lastLine(body)).toBe(stateLineOf(null));
  });

  it("edits the lowest-id bot comment when several carry the marker", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(
        commentsUrl(1),
        jsonResponse(200, [botComment(9, null), botComment(3, null)]),
      ),
      noTestReport(),
      on(commentUrl(3), jsonResponse(200, { id: 3 })),
    );

    await main(["pending"], BASE_ENV, { fetch: fetchFn });

    expect(writes(calls)[0]?.url).toBe(commentUrl(3));
  });

  it("never prints the token or a secret env value, and never puts them in a request body", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(commentsUrl(1), jsonResponse(200, [])),
      noTestReport(),
      on(createCommentUrl, jsonResponse(201, { id: 5 })),
    );

    await main(
      ["pending"],
      { ...BASE_ENV, SOME_SECRET: SECRET },
      { fetch: fetchFn },
    );

    const printed = stdout.join("") + stderr.join("");
    expect(printed).not.toContain(TOKEN);
    expect(printed).not.toContain(SECRET);
    for (const call of calls) {
      const body = JSON.stringify(call.body ?? null);
      expect(body).not.toContain(TOKEN);
      expect(body).not.toContain(SECRET);
    }
    expect(calls[0]?.init.headers?.Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it("throws for a GITHUB_SERVER_URL other than https://github.com", async () => {
    const fetchFn = vi.fn();
    let message = "";
    try {
      await main(
        ["pending"],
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
  ])("throws when the PR read returns %s", async (_label, response) => {
    const { fetchFn } = fakeFetch(on(pullUrl, response));

    await expect(
      main(["pending"], BASE_ENV, { fetch: fetchFn }),
    ).rejects.toThrow(/could not verify pull request #12 state/);
  });

  it("throws when the PR read cannot reach GitHub", async () => {
    const { fetchFn } = fakeFetch(
      on(pullUrl, () => {
        throw new Error("network down");
      }),
    );

    await expect(
      main(["pending"], BASE_ENV, { fetch: fetchFn }),
    ).rejects.toThrow(/could not verify pull request #12 state.*network down/);
  });

  it("throws when the create answer is not 201", async () => {
    const { fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(commentsUrl(1), jsonResponse(200, [])),
      noTestReport(),
      on(createCommentUrl, jsonResponse(200, { id: 5 })),
    );

    await expect(
      main(["pending"], BASE_ENV, { fetch: fetchFn }),
    ).rejects.toThrow(/returned 200, expected 201/);
  });

  it("throws when the update answer is not 200", async () => {
    const { fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(commentsUrl(1), jsonResponse(200, [botComment(7, null)])),
      noTestReport(),
      on(commentUrl(7), jsonResponse(201, { id: 7 })),
    );

    await expect(
      main(["result"], RESULT_ENV, { fetch: fetchFn }),
    ).rejects.toThrow(/returned 201, expected 200/);
  });

  it.each(["0", "12a", "../12", ""])(
    "rejects PR_NUMBER %j before any fetch",
    async (value) => {
      const fetchFn = vi.fn();
      await expect(
        main(
          ["pending"],
          { ...BASE_ENV, PR_NUMBER: value },
          { fetch: fetchFn },
        ),
      ).rejects.toThrow(/PR_NUMBER/);
      expect(fetchFn).not.toHaveBeenCalled();
    },
  );

  it("rejects a bad HEAD_SHA, GITHUB_RUN_ID or BUILD_RESULT before any fetch", async () => {
    const fetchFn = vi.fn();
    await expect(
      main(["pending"], { ...BASE_ENV, HEAD_SHA: "ABC" }, { fetch: fetchFn }),
    ).rejects.toThrow(/HEAD_SHA/);
    await expect(
      main(
        ["pending"],
        { ...BASE_ENV, GITHUB_RUN_ID: "12a" },
        { fetch: fetchFn },
      ),
    ).rejects.toThrow(/GITHUB_RUN_ID/);
    await expect(
      main(
        ["result"],
        { ...RESULT_ENV, BUILD_RESULT: "green" },
        { fetch: fetchFn },
      ),
    ).rejects.toThrow(/BUILD_RESULT/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("rejects an unknown mode", async () => {
    await expect(main(["nope"], BASE_ENV, { fetch: vi.fn() })).rejects.toThrow(
      /usage/,
    );
  });

  it("links the highest attempt of the newest ci.yml test report in the body", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(commentsUrl(1), jsonResponse(200, [])),
      on(
        runsUrl(),
        jsonResponse(200, {
          workflow_runs: [
            { id: 20, path: ".github/workflows/ci.yml", head_sha: SHA },
          ],
        }),
      ),
      on(
        artifactsUrl(20),
        jsonResponse(200, {
          artifacts: [{ id: 6, name: `test-report-${SHA}-2`, expired: false }],
        }),
      ),
      on(createCommentUrl, jsonResponse(201, { id: 5 })),
    );

    await main(["pending"], BASE_ENV, { fetch: fetchFn });

    const body = bodyOf(writes(calls)[0]);
    expect(body).toContain(
      `- Test report: [test-report-${SHA}-2](https://github.com/${REPO}/actions/runs/20/artifacts/6)`,
    );
  });

  it("still writes the comment when the test report lookup fails", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(pullUrl, prOpen()),
      on(commentsUrl(1), jsonResponse(200, [])),
      on(runsUrl(), () => {
        throw new Error("network down");
      }),
      on(createCommentUrl, jsonResponse(201, { id: 5 })),
    );

    await main(["pending"], BASE_ENV, { fetch: fetchFn });

    expect(writes(calls)).toHaveLength(1);
    expect(bodyOf(writes(calls)[0])).toContain(
      `- Test report: not found for commit \`${SHA}\` when this comment was written (the CI E2E job may still be running)`,
    );
  });
});

describe("readServedCommit", () => {
  // The export lands in the next commit: reading it off the namespace keeps
  // this file loadable so each test below fails on its own.
  const readServedCommit = (
    prComment as unknown as {
      readServedCommit?: (
        url: string,
        fetchFn: (url: string, init?: FetchInit) => Promise<FakeResponse>,
      ) => Promise<string | null>;
    }
  ).readServedCommit as (
    url: string,
    fetchFn: (url: string, init?: FetchInit) => Promise<FakeResponse>,
  ) => Promise<string | null>;

  it("reads the served commit uncached and without following redirects", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(liveCommitUrl(URL), jsonResponse(200, { commit: SHA })),
    );

    await expect(readServedCommit(URL, fetchFn)).resolves.toBe(SHA);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(liveCommitUrl(URL));
    expect(calls[0]?.init.headers?.["Cache-Control"]).toBe("no-store");
    expect(calls[0]?.init.redirect).toBe("manual");
    expect(calls[0]?.init.signal).toBeInstanceOf(AbortSignal);
  });

  it("returns null when live-commit.json is not there", async () => {
    const { fetchFn } = fakeFetch(
      on(liveCommitUrl(URL), jsonResponse(404, { message: "Not Found" })),
    );

    await expect(readServedCommit(URL, fetchFn)).resolves.toBeNull();
  });

  it("returns null on a redirect instead of following it", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(liveCommitUrl(URL), textResponse(301, "")),
    );

    await expect(readServedCommit(URL, fetchFn)).resolves.toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("returns null for a non-JSON body", async () => {
    const { fetchFn } = fakeFetch(
      on(liveCommitUrl(URL), textResponse(200, "not json")),
    );

    await expect(readServedCommit(URL, fetchFn)).resolves.toBeNull();
  });

  it.each([
    ["an uppercase commit", SHA.toUpperCase()],
    ["a short commit", SHA.slice(0, 7)],
    ["a non-string commit", 42],
    ["a missing commit", undefined],
  ])("returns null for %s", async (_label, commit) => {
    const { fetchFn } = fakeFetch(
      on(
        liveCommitUrl(URL),
        jsonResponse(200, commit === undefined ? {} : { commit }),
      ),
    );

    await expect(readServedCommit(URL, fetchFn)).resolves.toBeNull();
  });

  it("returns null when the fetch throws", async () => {
    const { fetchFn } = fakeFetch(
      on(liveCommitUrl(URL), () => {
        throw new Error("network down");
      }),
    );

    await expect(readServedCommit(URL, fetchFn)).resolves.toBeNull();
  });
});

describe("findTestReport", () => {
  const ciRun = (id: number, over: Record<string, unknown> = {}) => ({
    id,
    path: ".github/workflows/ci.yml",
    head_sha: SHA,
    ...over,
  });
  const artifact = (
    id: number,
    attempt: number,
    over: Record<string, unknown> = {},
  ) => ({
    id,
    name: `test-report-${SHA}-${attempt}`,
    expired: false,
    ...over,
  });

  it("returns the highest attempt of the newest ci.yml run for this sha", async () => {
    const { calls, fetchFn } = fakeFetch(
      on(
        runsUrl(),
        jsonResponse(200, {
          workflow_runs: [
            ciRun(10),
            ciRun(30, { path: ".github/workflows/other.yml" }),
            ciRun(20),
          ],
        }),
      ),
      on(
        artifactsUrl(20),
        jsonResponse(200, {
          artifacts: [
            artifact(6, 3),
            artifact(5, 1),
            artifact(7, 2, { expired: true }),
          ],
        }),
      ),
      on(artifactsUrl(10), jsonResponse(200, { artifacts: [artifact(8, 9)] })),
    );

    await expect(findTestReport(REPO, TOKEN, SHA, fetchFn)).resolves.toEqual({
      name: `test-report-${SHA}-3`,
      url: `https://github.com/${REPO}/actions/runs/20/artifacts/6`,
    });
    // The older run is never read once the newest one has a report.
    expect(calls.map((call) => call.url)).toEqual([
      runsUrl(),
      artifactsUrl(20),
    ]);
  });

  it("falls through to an older run when the newest has no matching artifact", async () => {
    const { fetchFn } = fakeFetch(
      on(
        runsUrl(),
        jsonResponse(200, { workflow_runs: [ciRun(20), ciRun(10)] }),
      ),
      on(artifactsUrl(20), jsonResponse(200, { artifacts: [] })),
      on(artifactsUrl(10), jsonResponse(200, { artifacts: [artifact(8, 2)] })),
    );

    await expect(findTestReport(REPO, TOKEN, SHA, fetchFn)).resolves.toEqual({
      name: `test-report-${SHA}-2`,
      url: `https://github.com/${REPO}/actions/runs/10/artifacts/8`,
    });
  });

  it("ignores runs for another head, other workflows and names that are not test-report-<40 hex>-<attempt>", async () => {
    const { fetchFn } = fakeFetch(
      on(
        runsUrl(),
        jsonResponse(200, {
          workflow_runs: [
            ciRun(20, { head_sha: OLD_SHA }),
            ciRun(21, { path: ".github/workflows/web-preview.yml" }),
            ciRun(22),
          ],
        }),
      ),
      on(
        artifactsUrl(22),
        jsonResponse(200, {
          artifacts: [
            {
              id: 1,
              name: `test-report-${OLD_SHA.slice(0, 39)}-2`,
              expired: false,
            },
            { id: 2, name: "web-preview-dist", expired: false },
            { id: 3, name: `test-report-${SHA}-x`, expired: false },
          ],
        }),
      ),
    );

    await expect(findTestReport(REPO, TOKEN, SHA, fetchFn)).resolves.toBeNull();
  });

  it("finds the report named by the merge commit in the run for this head", async () => {
    // ci.yml names the artifact with github.sha, which on pull_request is
    // the merge commit, not the PR head the run is filtered by.
    const MERGE_SHA = "c1e057f106f349831997385e07db05445e4a1b28";
    const { fetchFn } = fakeFetch(
      on(runsUrl(), jsonResponse(200, { workflow_runs: [ciRun(22)] })),
      on(
        artifactsUrl(22),
        jsonResponse(200, {
          artifacts: [
            { id: 9, name: `test-report-${MERGE_SHA}-1`, expired: false },
          ],
        }),
      ),
    );

    await expect(findTestReport(REPO, TOKEN, SHA, fetchFn)).resolves.toEqual({
      name: `test-report-${MERGE_SHA}-1`,
      url: `https://github.com/${REPO}/actions/runs/22/artifacts/9`,
    });
  });

  it("returns null when a fetch fails", async () => {
    const { fetchFn } = fakeFetch(
      on(runsUrl(), () => {
        throw new Error("network down");
      }),
    );

    await expect(findTestReport(REPO, TOKEN, SHA, fetchFn)).resolves.toBeNull();
  });

  it("returns null when an answer is unreadable", async () => {
    const { fetchFn } = fakeFetch(on(runsUrl(), textResponse(200, "not json")));

    await expect(findTestReport(REPO, TOKEN, SHA, fetchFn)).resolves.toBeNull();
  });
});
