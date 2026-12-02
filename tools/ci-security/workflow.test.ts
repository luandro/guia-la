import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

/**
 * Static checks for the Phase 05 PR 05-7b security jobs in ci.yml: gitleaks
 * (checksum-verified MIT binary) and dependency-review (always runs, decides
 * inside itself), both required through the Fast gate's needs list.
 */

const root = join(import.meta.dirname, "..", "..");
const raw = readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf8");
const workflow = parseYaml(raw) as {
  jobs: Record<string, Job>;
};

interface Step {
  id?: string;
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  with?: Record<string, unknown>;
}
interface Job {
  needs?: string[];
  if?: string;
  env?: Record<string, string>;
  permissions?: Record<string, string>;
  "timeout-minutes"?: number;
  "continue-on-error"?: unknown;
  steps?: Step[];
}

const gitleaks = workflow.jobs.gitleaks;
const review = workflow.jobs["dependency-review"];

describe("ci.yml security jobs", () => {
  it("defines both jobs with a timeout, no job-level if, no continue-on-error", () => {
    for (const job of [gitleaks, review]) {
      expect(job).toBeDefined();
      expect(job["timeout-minutes"]).toBeGreaterThan(0);
      expect(job.if).toBeUndefined();
      expect(job["continue-on-error"]).toBeUndefined();
    }
    expect(raw).not.toMatch(/continue-on-error/);
  });

  it("requires both through the Fast gate needs list", () => {
    expect(workflow.jobs.gate.needs).toEqual(
      expect.arrayContaining(["gitleaks", "dependency-review"]),
    );
  });

  it("grants read-only permissions at top level and on both jobs", () => {
    expect(
      (workflow as unknown as { permissions: unknown }).permissions,
    ).toEqual({ contents: "read" });
    expect(review.permissions).toEqual({ contents: "read" });
  });

  it("gitleaks: validates the PR shas and config files before scanning, then scans the pinned range with merge diffs", () => {
    const steps = gitleaks.steps ?? [];
    const guardIdx = steps.findIndex((s) =>
      s.run?.includes("gitleaks-pr-guard.sh"),
    );
    const scanIdx = steps.findIndex((s) => s.run?.includes("--log-opts"));
    expect(guardIdx).toBeGreaterThan(-1);
    expect(scanIdx).toBeGreaterThan(guardIdx);
    const scan = steps[scanIdx].run ?? "";
    expect(scan).toContain('"-m $BASE_SHA..$HEAD_SHA"');
    expect(steps[guardIdx].run).toContain('"$BASE_SHA" "$HEAD_SHA"');
    // Label approval is queried live, so the guard step needs the API env.
    const genv = steps[guardIdx].env as Record<string, string> | undefined;
    expect(genv?.GH_TOKEN).toContain("github.token");
    expect(genv?.PR_NUMBER).toContain("github.event.pull_request.number");
    expect(genv?.REPO_OWNER).toContain("github.repository_owner");
  });

  it("gitleaks: only the gitleaks job gets the extra read scopes", () => {
    expect(gitleaks.permissions).toEqual({
      contents: "read",
      "pull-requests": "read",
      issues: "read",
    });
    expect(review.permissions).toEqual({ contents: "read" });
  });

  it("dependency-review: an unexpected applies output fails the job", () => {
    const steps = review.steps ?? [];
    const na = steps.find((s) => s.name === "Not applicable");
    expect(na?.if).toContain("== 'false'");
    const fail = steps.find((s) => s.name === "Fail on unexpected decision");
    expect(fail?.if).toContain("!= 'true'");
    expect(fail?.if).toContain("!= 'false'");
    expect(fail?.run).toContain("exit 1");
  });

  it("pins every action in the new jobs by full commit SHA", () => {
    const uses = [...(gitleaks.steps ?? []), ...(review.steps ?? [])]
      .map((s) => s.uses)
      .filter((u): u is string => u !== undefined);
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) {
      expect(u).toMatch(/@[0-9a-f]{40}$/);
    }
  });

  it("gitleaks: pinned version, SHA-256 verified before extract, --redact, no gitleaks-action", () => {
    expect(gitleaks.env?.GITLEAKS_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(gitleaks.env?.GITLEAKS_SHA256).toMatch(/^[0-9a-f]{64}$/);
    const steps = gitleaks.steps ?? [];
    expect(steps.some((s) => s.uses?.includes("gitleaks-action"))).toBe(false);
    const install = steps.find((s) => s.run?.includes("sha256sum"))?.run ?? "";
    expect(install.indexOf("sha256sum")).toBeGreaterThan(-1);
    expect(install.indexOf("sha256sum")).toBeLessThan(install.indexOf("tar "));
    const scan = steps.find((s) => s.run?.includes("--log-opts")) ?? {};
    expect(scan.run).toContain("--redact");
    expect(scan.run).toContain("--log-opts");
    expect(raw).toContain("gitleaks_8.30.1_checksums.txt");
  });

  it("dependency-review: decides in a step, action gated by step output, high severity, no warn-only", () => {
    const steps = review.steps ?? [];
    const decide = steps.find((s) => s.id === "applies");
    expect(decide?.run).toContain("dependency-review-applies.sh");
    const action = steps.find((s) =>
      s.uses?.startsWith("actions/dependency-review-action@"),
    );
    expect(action?.if).toContain("steps.applies.outputs.applies == 'true'");
    expect(action?.with?.["fail-on-severity"]).toBe("high");
    expect(JSON.stringify(action?.with)).not.toMatch(/warn-only/);
    expect(raw).not.toMatch(/warn-only:/);
  });
});

describe("dependency-review-applies.sh", () => {
  const script = join(root, "scripts", "ci", "dependency-review-applies.sh");
  // Strip GIT_* so a git hook environment cannot redirect the temp repo.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
  ) as NodeJS.ProcessEnv;

  function git(cwd: string, ...args: string[]): string {
    return execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", ...args],
      { cwd, env, encoding: "utf8" },
    ).trim();
  }

  function run(cwd: string, ...args: string[]): string {
    return execFileSync("bash", [script, ...args], {
      cwd,
      env,
      encoding: "utf8",
    });
  }

  function repoWith(changed: string): {
    dir: string;
    base: string;
    head: string;
  } {
    const dir = mkdtempSync(join(tmpdir(), "depreview-"));
    git(dir, "init", "-q");
    writeFileSync(join(dir, "a.txt"), "a");
    git(dir, "add", ".");
    git(dir, "commit", "-qm", "base");
    const base = git(dir, "rev-parse", "HEAD");
    mkdirSync(join(dir, changed, ".."), { recursive: true });
    writeFileSync(join(dir, changed), "x");
    git(dir, "add", ".");
    git(dir, "commit", "-qm", "head");
    return { dir, base, head: git(dir, "rev-parse", "HEAD") };
  }

  it("is not applicable on push", () => {
    const { dir, base, head } = repoWith("package.json");
    expect(run(dir, "push", base, head)).toContain("applies=false");
  });

  it("is not applicable when no manifest or lockfile changed", () => {
    const { dir, base, head } = repoWith("docs/readme.md");
    expect(run(dir, "pull_request", base, head)).toContain("applies=false");
  });

  it.each([
    "pnpm-lock.yaml",
    "apps/app/package.json",
    ".github/workflows/ci.yml",
  ])("applies when %s changed", (file) => {
    const { dir, base, head } = repoWith(file);
    expect(run(dir, "pull_request", base, head)).toContain("applies=true");
  });

  it("fails closed on a bad sha", () => {
    const { dir } = repoWith("docs/x.md");
    expect(() => run(dir, "pull_request", "deadbeef", "cafebabe")).toThrow();
  });
});

describe("dependency-review-applies.sh: merge base and path quoting", () => {
  const script = join(root, "scripts", "ci", "dependency-review-applies.sh");
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
    ),
    // Default quotePath, as on a GitHub runner.
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_SYSTEM: "/dev/null",
  } as NodeJS.ProcessEnv;
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function git(cwd: string, ...args: string[]): string {
    return execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", ...args],
      { cwd, env, encoding: "utf8" },
    ).trim();
  }
  function commit(dir: string, file: string): string {
    mkdirSync(join(dir, file, ".."), { recursive: true });
    writeFileSync(join(dir, file), String(Math.random()));
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", file);
    return git(dir, "rev-parse", "HEAD");
  }
  function init(): string {
    const dir = mkdtempSync(join(tmpdir(), "depreview2-"));
    dirs.push(dir);
    git(dir, "init", "-q", "-b", "main");
    commit(dir, "a.txt");
    return dir;
  }
  function run(dir: string, base: string, head: string): string {
    return execFileSync("bash", [script, "pull_request", base, head], {
      cwd: dir,
      env,
      encoding: "utf8",
    });
  }

  it("ignores changes that only landed on the base branch after the merge base", () => {
    const dir = init();
    git(dir, "checkout", "-q", "-b", "feature");
    const head = commit(dir, "docs/x.md");
    git(dir, "checkout", "-q", "main");
    const base = commit(dir, "package.json");
    expect(run(dir, base, head)).toContain("applies=false");
  });

  it("applies for a manifest under a non-ASCII path", () => {
    const dir = init();
    const base = git(dir, "rev-parse", "HEAD");
    const head = commit(dir, "packages/belém/package.json");
    expect(run(dir, base, head)).toContain("applies=true");
  });
});

describe("gitleaks-pr-guard.sh", () => {
  const script = join(root, "scripts", "ci", "gitleaks-pr-guard.sh");
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
  ) as NodeJS.ProcessEnv;
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function git(cwd: string, ...args: string[]): string {
    return execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", ...args],
      { cwd, env, encoding: "utf8" },
    ).trim();
  }
  function setup(changed: string): { dir: string; base: string; head: string } {
    const dir = mkdtempSync(join(tmpdir(), "glguard-"));
    dirs.push(dir);
    git(dir, "init", "-q");
    writeFileSync(join(dir, "a.txt"), "a");
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "base");
    const base = git(dir, "rev-parse", "HEAD");
    mkdirSync(join(dir, changed, ".."), { recursive: true });
    writeFileSync(join(dir, changed), "x");
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "head");
    return { dir, base, head: git(dir, "rev-parse", "HEAD") };
  }
  function run(dir: string, ...args: string[]) {
    try {
      return {
        code: 0,
        out: execFileSync("bash", [script, ...args], {
          cwd: dir,
          env,
          encoding: "utf8",
          stdio: "pipe",
        }),
      };
    } catch (e) {
      const err = e as { status: number; stderr: string };
      return { code: err.status, out: err.stderr };
    }
  }

  it("passes for a clean range", () => {
    const { dir, base, head } = setup("b.txt");
    expect(run(dir, base, head).code).toBe(0);
  });

  it.each([
    ["empty base", "", "HEAD"],
    ["empty head", "HEAD", ""],
  ])("fails closed on %s", (_n, base, head) => {
    const { dir } = setup("b.txt");
    expect(run(dir, base, head).code).not.toBe(0);
  });

  it("fails closed on an unresolvable sha", () => {
    const { dir, head } = setup("b.txt");
    const r = run(dir, "0".repeat(40), head);
    expect(r.code).not.toBe(0);
  });

  it.each([".gitleaksignore", ".gitleaks.toml", "sub/.gitleaksignore"])(
    "fails when the PR changes %s and asks for owner review",
    (file) => {
      const { dir, base, head } = setup(file);
      const r = run(dir, base, head);
      expect(r.code).not.toBe(0);
      expect(r.out).toContain("owner review");
    },
  );
});

describe("gitleaks-pr-guard.sh: owner label approval", () => {
  const script = join(root, "scripts", "ci", "gitleaks-pr-guard.sh");
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  const ev = (
    event: string,
    login: string,
    label = "gitleaks-config-approved",
  ) => ({
    event,
    label: { name: label },
    actor: { login },
  });

  /** A repo whose PR range changes (or not) .gitleaksignore, and a fake gh. */
  function setup(opts: {
    configChange: boolean;
    gh: "events" | "fail";
    events?: unknown[];
  }) {
    const dir = mkdtempSync(join(tmpdir(), "glapprove-"));
    dirs.push(dir);
    const bin = join(dir, "bin");
    mkdirSync(bin);
    const repo = join(dir, "repo");
    mkdirSync(repo);
    const calls = join(dir, "gh-calls");
    const env = {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
      ),
      PATH: bin + ":" + process.env.PATH,
      GITHUB_REPOSITORY: "owner/repo",
      REPO_OWNER: "owner",
      PR_NUMBER: "7",
      GH_TOKEN: "x",
    } as NodeJS.ProcessEnv;
    const git = (...a: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], {
        cwd: repo,
        env,
        encoding: "utf8",
      }).trim();
    git("init", "-q");
    writeFileSync(join(repo, "a.txt"), "a");
    git("add", "-A");
    git("commit", "-qm", "base");
    const base = git("rev-parse", "HEAD");
    writeFileSync(
      join(repo, opts.configChange ? ".gitleaksignore" : "b.txt"),
      "x",
    );
    git("add", "-A");
    git("commit", "-qm", "head");
    const head = git("rev-parse", "HEAD");
    const fixture = join(dir, "events.json");
    // gh api --paginate --slurp prints an array of pages.
    writeFileSync(fixture, JSON.stringify([opts.events ?? []]));
    writeFileSync(
      join(bin, "gh"),
      opts.gh === "fail"
        ? `#!/bin/sh\necho "$@" >> "${calls}"\necho "HTTP 500" >&2\nexit 1\n`
        : `#!/bin/sh\necho "$@" >> "${calls}"\ncat "${fixture}"\n`,
    );
    chmodSync(join(bin, "gh"), 0o755);
    const run = () => {
      try {
        return {
          code: 0,
          out: execFileSync("bash", [script, base, head], {
            cwd: repo,
            env,
            encoding: "utf8",
            stdio: "pipe",
          }),
        };
      } catch (e) {
        const err = e as { status: number; stderr: string };
        return { code: err.status, out: err.stderr };
      }
    };
    return { run, called: () => existsSync(calls) };
  }

  it("passes when the owner applied the label", () => {
    const s = setup({
      configChange: true,
      gh: "events",
      events: [ev("labeled", "owner")],
    });
    expect(s.run().code).toBe(0);
  });

  it("fails when someone else applied the label", () => {
    const s = setup({
      configChange: true,
      gh: "events",
      events: [ev("labeled", "mallory")],
    });
    const r = s.run();
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("owner review");
  });

  it("fails when the owner labeled then the label was removed", () => {
    const s = setup({
      configChange: true,
      gh: "events",
      events: [ev("labeled", "owner"), ev("unlabeled", "owner")],
    });
    expect(s.run().code).not.toBe(0);
  });

  it("passes when relabeled by the owner after an earlier removal", () => {
    const s = setup({
      configChange: true,
      gh: "events",
      events: [
        ev("labeled", "mallory"),
        ev("unlabeled", "owner"),
        ev("labeled", "owner"),
      ],
    });
    expect(s.run().code).toBe(0);
  });

  it("fails when the latest label event is by someone else after an owner label", () => {
    const s = setup({
      configChange: true,
      gh: "events",
      events: [
        ev("labeled", "owner"),
        ev("unlabeled", "owner"),
        ev("labeled", "mallory"),
      ],
    });
    expect(s.run().code).not.toBe(0);
  });

  it("ignores other labels", () => {
    const s = setup({
      configChange: true,
      gh: "events",
      events: [ev("labeled", "owner", "something-else")],
    });
    expect(s.run().code).not.toBe(0);
  });

  it("fails closed on an API error", () => {
    const s = setup({ configChange: true, gh: "fail" });
    expect(s.run().code).not.toBe(0);
    expect(s.called()).toBe(true);
  });

  it("makes no API call when no config file changed", () => {
    const s = setup({ configChange: false, gh: "fail" });
    expect(s.run().code).toBe(0);
    expect(s.called()).toBe(false);
  });
});
