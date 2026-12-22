import { execFileSync, spawnSync } from "node:child_process";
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
  env?: Record<string, string>;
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
    // .gitattributes must come from the base, not the PR (gitleaks honors -diff).
    expect(scan).toContain('GIT_ATTR_SOURCE="$BASE_SHA"');
    expect(steps[guardIdx].run).toContain('"$BASE_SHA" "$HEAD_SHA"');
    // The approval comment is queried live, so the guard step needs the API env.
    const genv = steps[guardIdx].env;
    expect(genv?.GH_TOKEN).toContain("github.token");
    expect(genv?.PR_NUMBER).toContain("github.event.pull_request.number");
    expect(genv?.REPO_OWNER).toContain("github.repository_owner");
  });

  it("gitleaks: only the gitleaks job gets pull-requests read (owner approval comment)", () => {
    expect(gitleaks.permissions).toEqual({
      contents: "read",
      "pull-requests": "read",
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

  const madeDirs: string[] = [];
  afterEach(() => {
    for (const d of madeDirs.splice(0))
      rmSync(d, { recursive: true, force: true });
  });

  function repoWith(changed: string): {
    dir: string;
    base: string;
    head: string;
  } {
    const dir = mkdtempSync(join(tmpdir(), "depreview-"));
    madeDirs.push(dir);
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
    // Captured, not inherited: git's "fatal: bad revision" is the expected
    // failure here and must not read as a checkout error in a passing run
    // (#149). It is asserted, so a failure for any other reason still fails.
    const res = spawnSync(
      "bash",
      [script, "pull_request", "deadbeef", "cafebabe"],
      { cwd: dir, env, encoding: "utf8" },
    );
    const diagnostics = `exit ${res.status}\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`;
    expect(res.status, diagnostics).not.toBe(0);
    expect(res.stdout, diagnostics).not.toContain("applies=");
    expect(res.stderr, diagnostics).toContain(
      "bad revision 'deadbeef...cafebabe'",
    );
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

describe("gitleaks-pr-guard.sh: guarded changes and owner approval", () => {
  const script = join(root, "scripts", "ci", "gitleaks-pr-guard.sh");
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  // Built from parts so this file never carries the literal directive.
  const allow = "gitleaks:" + "allow";
  const APPROVAL = "gitleaks-config-approved";

  type Comment = {
    user: { login: string };
    body: string;
    created_at: string;
    updated_at: string;
  };
  const T0 = "2026-01-01T00:00:00Z";

  interface Opts {
    files: Record<string, string>;
    gh?: "comments" | "fail";
    pages?: (head: string) => Comment[][];
    /** Several head commits, in order; null deletes the file. Overrides files. */
    commits?: Record<string, string | null>[];
    /** Files present in the base commit, besides a.txt. */
    baseFiles?: Record<string, string>;
    /** Head becomes a merge commit whose resolution alone adds these files. */
    mergeResolution?: Record<string, string>;
    /** Build the head as an unrelated history (no merge base). */
    unrelated?: boolean;
  }

  function setup(opts: Opts) {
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
    git("init", "-q", "-b", "main");
    writeFileSync(join(repo, "a.txt"), "a\n");
    for (const [name, body] of Object.entries(opts.baseFiles ?? {})) {
      mkdirSync(join(repo, name, ".."), { recursive: true });
      writeFileSync(join(repo, name), body);
    }
    git("add", "-A");
    git("commit", "-qm", "base");
    const base = git("rev-parse", "HEAD");
    if (opts.unrelated) {
      git("checkout", "-q", "--orphan", "other");
      git("rm", "-rqf", ".");
    }
    (opts.commits ?? [opts.files]).forEach((files, i) => {
      for (const [name, body] of Object.entries(files)) {
        if (body === null) {
          rmSync(join(repo, name), { force: true });
          continue;
        }
        mkdirSync(join(repo, name, ".."), { recursive: true });
        writeFileSync(join(repo, name), body);
      }
      git("add", "-A");
      git("commit", "-qm", "head " + i);
    });
    if (opts.mergeResolution) {
      git("checkout", "-q", "-b", "side", base);
      writeFileSync(join(repo, "side.txt"), "s\n");
      git("add", "-A");
      git("commit", "-qm", "side");
      git("checkout", "-q", "main");
      git("merge", "--no-ff", "--no-commit", "side");
      for (const [name, body] of Object.entries(opts.mergeResolution)) {
        writeFileSync(join(repo, name), body);
      }
      git("add", "-A");
      git("commit", "-qm", "merge");
    }
    const head = git("rev-parse", "HEAD");
    const fixture = join(dir, "comments.json");
    writeFileSync(fixture, JSON.stringify(opts.pages?.(head) ?? [[]]));
    writeFileSync(
      join(bin, "gh"),
      opts.gh === "fail"
        ? `#!/bin/sh\necho "$@" >> "${calls}"\necho "HTTP 500" >&2\nexit 1\n`
        : `#!/bin/sh\necho "$@" >> "${calls}"\ncat "${fixture}"\n`,
    );
    chmodSync(join(bin, "gh"), 0o755);
    const run = (h = head) => {
      try {
        return {
          code: 0,
          out: execFileSync("bash", [script, base, h], {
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
    return { run, head, called: () => existsSync(calls), calls, repo };
  }

  const approve = (login: string, sha: string, extra = ""): Comment => ({
    user: { login },
    body: extra + APPROVAL + " " + sha + "\n",
    created_at: T0,
    updated_at: T0,
  });

  describe("what is guarded", () => {
    it.each([
      [".gitleaksignore"],
      [".gitleaks.toml"],
      ["sub/.gitleaksignore"],
      ["scripts/ci/anything.sh"],
      [".gitattributes"],
      ["sub/.gitattributes"],
    ])("%s needs approval and fails without it", (file) => {
      const r = setup({ files: { [file]: "x\n" }, pages: () => [[]] }).run();
      expect(r.code).not.toBe(0);
      expect(r.out).toContain("owner review");
    });

    it("an added inline allow directive needs approval", () => {
      const r = setup({
        files: { "src.ts": `const k = "x"; // ${allow}\n` },
        pages: () => [[]],
      }).run();
      expect(r.code).not.toBe(0);
      expect(r.out).toContain("owner review");
    });

    it("a path or text that merely looks similar passes without an API call", () => {
      const s = setup({
        files: { "scripts/cix/a.sh": "x\n", "notes.md": "gitleaks allow\n" },
        gh: "fail",
      });
      expect(s.run().code).toBe(0);
      expect(s.called()).toBe(false);
    });

    it("an added line starting with '++ ' still counts (not a diff header)", () => {
      const r = setup({
        files: { "src.ts": `++ i; // ${allow}\n` },
        pages: () => [[]],
      }).run();
      expect(r.code).not.toBe(0);
      expect(r.out).toContain("owner review");
    });

    it("a directive added in one commit and removed in the next still counts", () => {
      const r = setup({
        files: {},
        commits: [
          { "src.ts": `const k = "x"; // ${allow}\n` },
          { "src.ts": null },
        ],
        pages: () => [[]],
      }).run();
      expect(r.code).not.toBe(0);
      expect(r.out).toContain("owner review");
    });

    it("an early directive is not lost behind more than 64 KB of added lines", () => {
      const filler = "x".repeat(79) + "\n";
      const r = setup({
        files: { "big.txt": `// ${allow}\n` + filler.repeat(3000) },
        pages: () => [[]],
      }).run();
      expect(r.code).not.toBe(0);
      expect(r.out).toContain("owner review");
    });

    it("a directive added only in a merge resolution counts (-m)", () => {
      const r = setup({
        files: { "b.txt": "x\n" },
        mergeResolution: { "res.ts": `k(); // ${allow}\n` },
        pages: () => [[]],
      }).run();
      expect(r.code).not.toBe(0);
      expect(r.out).toContain("owner review");
    });

    it("a rename of a guarded file counts (--no-renames)", () => {
      const body = "line\n".repeat(50);
      const s = setup({
        baseFiles: { "scripts/ci/x.sh": body },
        files: {},
        commits: [{ "scripts/ci/x.sh": null, "moved.sh": body }],
        pages: () => [[]],
      });
      const r = s.run();
      expect(r.code).not.toBe(0);
      expect(r.out).toContain("owner review");
    });

    it("a directive inside a file git treats as binary still counts (--text)", () => {
      const r = setup({
        files: { "blob.dat": `\0\n// ${allow}\n` },
        pages: () => [[]],
      }).run();
      expect(r.code).not.toBe(0);
      expect(r.out).toContain("owner review");
    });

    it("fails closed when git diff fails (no merge base)", () => {
      const s = setup({
        files: { ".gitleaksignore": "x\n" },
        unrelated: true,
        pages: (h) => [[approve("owner", h)]],
      });
      expect(s.run().code).not.toBe(0);
    });
  });

  describe("owner approval comment bound to the head sha", () => {
    const files = { ".gitleaksignore": "x\n" };

    it("passes for an exact owner line with the head sha", () => {
      const s = setup({ files, pages: (h) => [[approve("owner", h)]] });
      const r = s.run();
      expect(r.code).toBe(0);
      expect(r.out).toContain("approved");
      expect(r.out).not.toContain("no guarded change");
    });

    it("matches the owner login case-insensitively and finds it on a later page", () => {
      const s = setup({
        files,
        pages: (h) => [
          [approve("someone", "0".repeat(40))],
          [approve("OWNER", h, "reviewed\n")],
        ],
      });
      expect(s.run().code).toBe(0);
    });

    it("fails when the owner approved an older sha (push after approval)", () => {
      const s = setup({
        files,
        pages: () => [[approve("owner", "a".repeat(40))]],
      });
      expect(s.run().code).not.toBe(0);
    });

    it("an edited approval comment does not count", () => {
      const s = setup({
        files,
        pages: (h) => [
          [{ ...approve("owner", h), updated_at: "2026-01-02T00:00:00Z" }],
        ],
      });
      expect(s.run().code).not.toBe(0);
    });

    it("fails when someone else posted the line", () => {
      const s = setup({ files, pages: (h) => [[approve("mallory", h)]] });
      expect(s.run().code).not.toBe(0);
    });

    it.each([
      ["a prefix", (h: string) => "ok " + APPROVAL + " " + h],
      ["a suffix", (h: string) => APPROVAL + " " + h + " later"],
      ["a short sha", (h: string) => APPROVAL + " " + h.slice(0, 12)],
      ["no sha", () => APPROVAL],
    ])("fails for a line with %s", (_n, line) => {
      const s = setup({
        files,
        pages: (h) => [
          [
            {
              user: { login: "owner" },
              body: line(h),
              created_at: T0,
              updated_at: T0,
            },
          ],
        ],
      });
      expect(s.run().code).not.toBe(0);
    });

    it("fails when the head argument is not a full 40-char sha", () => {
      const s = setup({ files, pages: (h) => [[approve("owner", h)]] });
      expect(s.run("HEAD").code).not.toBe(0);
    });

    it("fails closed on an API error", () => {
      const s = setup({ files, gh: "fail" });
      expect(s.run().code).not.toBe(0);
      expect(s.called()).toBe(true);
    });

    it("fails closed when the repo, PR number or owner env is missing", () => {
      const s = setup({ files, pages: (h) => [[approve("owner", h)]] });
      const r = (() => {
        try {
          execFileSync("bash", [script, "HEAD~1", "HEAD"], {
            cwd: s.repo,
            env: { PATH: process.env.PATH ?? "" },
            stdio: "pipe",
          });
          return 0;
        } catch (e) {
          return (e as { status: number }).status;
        }
      })();
      expect(r).not.toBe(0);
    });

    it("makes no API call when nothing guarded changed", () => {
      const s = setup({ files: { "b.txt": "x\n" }, gh: "fail" });
      expect(s.run().code).toBe(0);
      expect(s.called()).toBe(false);
    });
  });
});

describe("ci.yml runs the base copy of the gate scripts", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  const stepRun = (job: Job, id: string): string =>
    (job.steps ?? []).find((s) => s.run?.includes(id))?.run ?? "";

  function repoWithScripts(baseHas: boolean) {
    const dir = mkdtempSync(join(tmpdir(), "basecopy-"));
    dirs.push(dir);
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_")),
    ) as NodeJS.ProcessEnv;
    const git = (...a: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], {
        cwd: dir,
        env,
        encoding: "utf8",
      }).trim();
    git("init", "-q", "-b", "main");
    mkdirSync(join(dir, "scripts", "ci"), { recursive: true });
    const put = (who: string) => {
      for (const n of [
        "gitleaks-pr-guard.sh",
        "dependency-review-applies.sh",
      ]) {
        writeFileSync(
          join(dir, "scripts", "ci", n),
          `#!/bin/bash\necho "ran ${who} copy"\necho applies=false\n`,
        );
      }
    };
    writeFileSync(join(dir, "a.txt"), "a");
    if (baseHas) put("BASE");
    git("add", "-A");
    git("commit", "-qm", "base");
    const base = git("rev-parse", "HEAD");
    put("PR");
    git("add", "-A");
    git("commit", "-qm", "head");
    return { dir, base, head: git("rev-parse", "HEAD"), env };
  }

  function exec(
    run: string,
    r: ReturnType<typeof repoWithScripts>,
    baseSha: string = r.base,
  ): string {
    return execFileSync("bash", ["-c", run], {
      cwd: r.dir,
      encoding: "utf8",
      stdio: "pipe",
      env: {
        ...r.env,
        RUNNER_TEMP: r.dir,
        GITHUB_OUTPUT: join(r.dir, "gh-output"),
        EVENT_NAME: "pull_request",
        BASE_SHA: baseSha,
        HEAD_SHA: r.head,
      },
    });
  }

  const guardRun = stepRun(gitleaks, "gitleaks-pr-guard.sh");
  const applyRun = stepRun(review, "dependency-review-applies.sh");

  it.each([
    ["guard", guardRun],
    ["applicability", applyRun],
  ])("%s step executes the base copy when the base has one", (_n, run) => {
    expect(run).not.toBe("");
    expect(exec(run, repoWithScripts(true))).toContain("ran BASE copy");
  });

  it.each([
    ["guard", guardRun],
    ["applicability", applyRun],
  ])(
    "%s step fails closed when BASE_SHA is empty or unresolvable (never runs the PR copy)",
    (_n, run) => {
      // The PR copy is poisoned: it would print "ran PR copy" and succeed.
      for (const bad of ["", "0".repeat(40), "not-a-sha"]) {
        for (const has of [true, false]) {
          let out = "";
          let failed = false;
          try {
            out = exec(run, repoWithScripts(has), bad);
          } catch {
            failed = true;
          }
          expect(failed).toBe(true);
          expect(out).not.toContain("ran PR copy");
        }
      }
    },
  );

  it.each([
    ["guard", guardRun],
    ["applicability", applyRun],
  ])("%s step falls back to the PR copy on first introduction", (_n, run) => {
    expect(exec(run, repoWithScripts(false))).toContain("ran PR copy");
  });
});
