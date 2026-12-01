import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

  it("does not match unrelated files that share a prefix", () => {
    expect(isNativePath("apps/app/eas.json.bak")).toBe(false);
    expect(isNativePath("apps/app/src/eas.json")).toBe(false);
    expect(isNativePath("apps/app/package.json.lock")).toBe(false);
    expect(isNativePath("apps/app/android-notes.md")).toBe(false);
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
  function runCli(env: Record<string, string>) {
    const dir = mkdtempSync(join(tmpdir(), "guia-native-decide-"));
    tempDirs.push(dir);
    const output = join(dir, "github-output");
    const result = spawnSync(process.execPath, [CLI], {
      encoding: "utf8",
      env: {
        PATH: process.env.PATH ?? "/usr/bin:/bin",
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

  it("writes build=false for a UI-only pull request", () => {
    const run = runCli({
      EVENT_NAME: "pull_request",
      EVENT_ACTION: "synchronize",
      PR_LABELS: JSON.stringify([]),
      CHANGED_FILES: "apps/app/src/app/index.tsx\n",
      HEAD_REPO: "luandro/guia.la",
      BASE_REPO: "luandro/guia.la",
    });

    expect(run.status).toBe(0);
    expect(readFileSync(run.output, "utf8")).toContain("build=false");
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
      CHANGED_FILES: "",
      HEAD_REPO: "luandro/guia.la",
      BASE_REPO: "luandro/guia.la",
    });

    expect(run.status).toBe(0);
    expect(readFileSync(run.output, "utf8")).toContain("build=true");
  });
});
