import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { NATIVE_PATH_PATTERNS, decide, isNativePath } from "./decide.mjs";

/**
 * Trigger policy for native EAS builds (Phase 04, PR 04-7). D-08 and D-16:
 * builds run on the `native` PR label, a native path filter, a weekly
 * schedule and a manual dispatch; never nightly and never on every PR push.
 * Each unwanted build spends one Android and one iOS simulator slot out of
 * the 15 + 15 monthly free allowance, so every rule is pinned here.
 */

const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, "decide.mjs");

const repo = { headRepo: "luandro/guia.la", baseRepo: "luandro/guia.la" };
const uiOnly = ["apps/app/src/app/index.tsx", "README.md"];
const nativeFile = "apps/app/eas.json";

function pr(overrides: Record<string, unknown>) {
  return decide({
    eventName: "pull_request",
    action: "opened",
    labelName: "",
    labels: [],
    changedFiles: [],
    ...repo,
    ...overrides,
  });
}

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { force: true, recursive: true });
  }
});

/**
 * Env for git in a throwaway repo. Drops every GIT_* variable inherited from
 * a parent git process: a pre-push hook exports GIT_DIR and friends, and
 * without this the "temp" init, config and commit hit the real repository
 * (it happened once: core.bare and a test identity landed in .git/config).
 * Global and system config are ignored too, so no user hook runs here.
 */
function isolatedGitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (!key.startsWith("GIT_")) env[key] = value;
  }
  return {
    ...env,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
  };
}

function gitIn(dir: string, args: string[]): string {
  const result = spawnSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    env: isolatedGitEnv(),
  });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
  }
  return result.stdout.trim();
}

/** A real repository for the CLI, which runs git itself. */
function tempRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "guia-native-decide-"));
  tempDirs.push(dir);
  gitIn(dir, ["init", "-b", "main"]);
  // Refuse to go on unless git really made a new repository at dir.
  const top = realpathSync(gitIn(dir, ["rev-parse", "--show-toplevel"]));
  if (top !== realpathSync(dir)) {
    throw new Error(`temp repo escaped to ${top}`);
  }
  gitIn(dir, ["config", "user.email", "agent@example.com"]);
  gitIn(dir, ["config", "user.name", "Agent"]);
  return dir;
}

function commit(
  dir: string,
  files: Record<string, string>,
  message: string,
): string {
  for (const [path, content] of Object.entries(files)) {
    const target = join(dir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  gitIn(dir, ["add", "-A"]);
  gitIn(dir, ["commit", "-m", message]);
  return gitIn(dir, ["rev-parse", "HEAD"]);
}

describe("decide: event triggers", () => {
  it("builds on the weekly schedule", () => {
    const result = decide({
      eventName: "schedule",
      action: "",
      labelName: "",
      labels: [],
      changedFiles: [],
      ...repo,
    });

    expect(result.build).toBe(true);
    expect(result.reason).toMatch(/schedule/i);
  });

  it("builds on manual dispatch", () => {
    const result = decide({
      eventName: "workflow_dispatch",
      action: "",
      labelName: "",
      labels: [],
      changedFiles: [],
      ...repo,
    });

    expect(result.build).toBe(true);
    expect(result.reason).toMatch(/dispatch/i);
  });
});

describe("decide: fork pull requests never build", () => {
  it("skips a fork PR even when it carries the native label", () => {
    const result = pr({
      action: "labeled",
      labelName: "native",
      changedFiles: [nativeFile],
      headRepo: "someone/guia.la",
      baseRepo: "luandro/guia.la",
    });

    expect(result.build).toBe(false);
    expect(result.reason).toMatch(/fork/i);
  });

  it("skips a fork PR on a native path change", () => {
    const result = pr({
      action: "synchronize",
      changedFiles: [nativeFile],
      headRepo: "someone/guia.la",
    });

    expect(result.build).toBe(false);
  });
});

describe("decide: the native label", () => {
  it("builds when the native label is applied", () => {
    const result = pr({
      action: "labeled",
      labelName: "native",
      labels: ["native"],
      changedFiles: uiOnly,
    });

    expect(result.build).toBe(true);
    expect(result.reason).toMatch(/native/);
  });

  it("skips any other label", () => {
    const result = pr({
      action: "labeled",
      labelName: "documentation",
      labels: ["documentation"],
      changedFiles: [nativeFile],
    });

    expect(result.build).toBe(false);
    expect(result.reason).toMatch(/documentation/);
  });

  it("skips opened when the pull request already carries the label", () => {
    // GitHub sends opened and then labeled for a PR opened with the label,
    // so building here would spend two builds for one pull request.
    const result = pr({
      action: "opened",
      labels: ["native"],
      changedFiles: [nativeFile],
    });

    expect(result.build).toBe(false);
    expect(result.reason).toMatch(/labeled/);
  });

  it("still builds reopened with the label, because no labeled event fires", () => {
    const result = pr({
      action: "reopened",
      labels: ["native"],
      changedFiles: [nativeFile],
    });

    expect(result.build).toBe(true);
  });
});

describe("decide: the native path filter", () => {
  it("skips a UI-only PR", () => {
    const result = pr({ action: "synchronize", changedFiles: uiOnly });

    expect(result.build).toBe(false);
  });

  it("builds when eas.json changes without the label", () => {
    const result = pr({ action: "opened", changedFiles: [nativeFile] });

    expect(result.build).toBe(true);
    expect(result.reason).toContain(nativeFile);
  });

  it("builds on synchronize when the pushed range touches a native path", () => {
    const result = pr({
      action: "synchronize",
      changedFiles: ["apps/app/src/a.ts", "apps/app/app.config.ts"],
    });

    expect(result.build).toBe(true);
  });

  it("builds on reopened when a native path changed", () => {
    const result = pr({
      action: "reopened",
      changedFiles: ["apps/app/plugins/with-android.ts"],
    });

    expect(result.build).toBe(true);
  });

  it("matches every exported pattern", () => {
    for (const pattern of NATIVE_PATH_PATTERNS) {
      const sample = pattern
        .replace(/\*\*/g, "example/file.ts")
        .replace(/\*/g, "x");
      expect(isNativePath(sample), pattern).toBe(true);
    }
  });

  it("treats the app assets as native inputs", () => {
    // app.config.ts points the icon and the splash at these files.
    expect(isNativePath("apps/app/assets/images/icon.png")).toBe(true);
    expect(isNativePath("apps/app/assets/images/splash-icon.png")).toBe(true);
  });

  it("does not treat the lockfile as a native input", () => {
    // Every tool or Dependabot bump would then spend two builds. The weekly
    // schedule catches lockfile-only native changes within a week and the
    // native label covers urgent ones.
    expect(isNativePath("pnpm-lock.yaml")).toBe(false);
  });

  it("does not match unrelated files that share a prefix", () => {
    expect(isNativePath("apps/app/eas.json.bak")).toBe(false);
    expect(isNativePath("apps/app/src/eas.json")).toBe(false);
    expect(isNativePath("apps/app/package.json.lock")).toBe(false);
    expect(isNativePath("apps/app/android-notes.md")).toBe(false);
  });
});

describe("decide: unavailable push range", () => {
  it("skips synchronize when the history was rewritten", () => {
    // changedFiles() returns null when the pushed-from commit is gone and
    // origin cannot supply it. Building then could submit an unrelated
    // commit, so the label is the way in.
    const result = pr({ action: "synchronize", changedFiles: null });

    expect(result.build).toBe(false);
    expect(result.reason).toContain("history rewritten");
    expect(result.reason).toContain("native label");
  });

  it("does not treat null as an empty change set for other events", () => {
    const schedule = decide({
      eventName: "schedule",
      action: "",
      labelName: "",
      labels: [],
      changedFiles: null,
      ...repo,
    });

    expect(schedule.build).toBe(true);
  });
});

describe("decide: everything else", () => {
  it("skips an ordinary push", () => {
    const result = decide({
      eventName: "push",
      action: "",
      labelName: "",
      labels: [],
      changedFiles: [nativeFile],
      ...repo,
    });

    expect(result.build).toBe(false);
  });

  it("skips unlisted pull_request actions", () => {
    for (const action of ["closed", "assigned", "review_requested"]) {
      expect(pr({ action, changedFiles: [nativeFile] }).build, action).toBe(
        false,
      );
    }
  });

  it("skips an unknown event name", () => {
    const result = decide({
      eventName: "issues",
      action: "opened",
      labelName: "",
      labels: [],
      changedFiles: [],
      ...repo,
    });

    expect(result.build).toBe(false);
  });
});

describe("decide: reason", () => {
  it("is a non-empty single line for every rule", () => {
    const cases = [
      pr({ action: "labeled", labelName: "native" }),
      pr({ action: "labeled", labelName: "docs" }),
      pr({ action: "opened", changedFiles: [nativeFile] }),
      pr({ action: "opened", changedFiles: uiOnly }),
      pr({ action: "synchronize", headRepo: "fork/guia.la" }),
      decide({
        eventName: "schedule",
        action: "",
        labelName: "",
        labels: [],
        changedFiles: [],
        ...repo,
      }),
      decide({
        eventName: "workflow_dispatch",
        action: "",
        labelName: "",
        labels: [],
        changedFiles: [],
        ...repo,
      }),
      decide({
        eventName: "push",
        action: "",
        labelName: "",
        labels: [],
        changedFiles: [],
        ...repo,
      }),
    ];

    for (const result of cases) {
      expect(result.reason.length).toBeGreaterThan(0);
      expect(result.reason).not.toContain("\n");
    }
  });
});

describe("decide.mjs CLI", () => {
  function runCli(env: Record<string, string>, cwd?: string) {
    const dir = mkdtempSync(join(tmpdir(), "guia-native-output-"));
    tempDirs.push(dir);
    const output = join(dir, "github-output");
    const result = spawnSync(process.execPath, [CLI], {
      encoding: "utf8",
      cwd,
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        HOME: process.env.HOME ?? "",
        GITHUB_OUTPUT: output,
        ...env,
      },
    });

    return {
      output,
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  }

  it("writes build=true and a reason for a dispatched run", () => {
    const run = runCli({ EVENT_NAME: "workflow_dispatch" });

    expect(run.status).toBe(0);
    const written = readFileSync(run.output, "utf8");
    expect(written).toContain("build=true");
    expect(written).toMatch(/^reason=.+$/m);
    expect(run.stdout).toMatch(/reason=/);
  });

  it("writes build=false for a UI-only push", () => {
    const dir = tempRepo();
    const base = commit(dir, { "README.md": "base\n" }, "base");
    gitIn(dir, ["checkout", "-b", "feature"]);
    const first = commit(
      dir,
      { "apps/app/src/app/index.tsx": "export {};\n" },
      "ui",
    );
    const second = commit(
      dir,
      { "apps/app/src/app/other.tsx": "export {};\n" },
      "more ui",
    );

    const run = runCli(
      {
        EVENT_NAME: "pull_request",
        EVENT_ACTION: "synchronize",
        PR_LABELS: JSON.stringify([]),
        BEFORE_SHA: first,
        AFTER_SHA: second,
        PR_BASE_SHA: base,
        PR_HEAD_SHA: second,
        HEAD_REPO: "luandro/guia.la",
        BASE_REPO: "luandro/guia.la",
      },
      dir,
    );

    expect(run.status).toBe(0);
    expect(readFileSync(run.output, "utf8")).toContain("build=false");
  });

  it("writes build=true for a push that touches a native path", () => {
    const dir = tempRepo();
    const base = commit(dir, { "README.md": "base\n" }, "base");
    gitIn(dir, ["checkout", "-b", "feature"]);
    const first = commit(
      dir,
      { "apps/app/src/app/index.tsx": "export {};\n" },
      "ui",
    );
    const second = commit(dir, { "apps/app/eas.json": "{}\n" }, "native");

    const run = runCli(
      {
        EVENT_NAME: "pull_request",
        EVENT_ACTION: "synchronize",
        PR_LABELS: JSON.stringify([]),
        BEFORE_SHA: first,
        AFTER_SHA: second,
        PR_BASE_SHA: base,
        PR_HEAD_SHA: second,
        HEAD_REPO: "luandro/guia.la",
        BASE_REPO: "luandro/guia.la",
      },
      dir,
    );

    expect(run.status).toBe(0);
    expect(readFileSync(run.output, "utf8")).toContain("build=true");
  });

  it("appends to GITHUB_OUTPUT instead of truncating it", () => {
    const dir = mkdtempSync(join(tmpdir(), "guia-native-decide-"));
    tempDirs.push(dir);
    const output = join(dir, "github-output");
    writeFileSync(output, "previous=kept\n");

    const result = spawnSync(process.execPath, [CLI], {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
        GITHUB_OUTPUT: output,
        EVENT_NAME: "schedule",
      },
    });

    expect(result.status).toBe(0);
    expect(readFileSync(output, "utf8")).toContain("previous=kept");
  });

  it("reads a malformed PR_LABELS value without throwing", () => {
    const run = runCli({
      EVENT_NAME: "pull_request",
      EVENT_ACTION: "labeled",
      LABEL_NAME: "native",
      PR_LABELS: "not json",
      HEAD_REPO: "luandro/guia.la",
      BASE_REPO: "luandro/guia.la",
    });

    expect(run.status).toBe(0);
    expect(readFileSync(run.output, "utf8")).toContain("build=true");
  });
});
