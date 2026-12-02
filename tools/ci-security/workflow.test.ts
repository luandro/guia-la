import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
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

  it("grants read-only permissions", () => {
    expect(review.permissions).toEqual({ contents: "read" });
    expect(gitleaks.permissions ?? { contents: "read" }).toEqual({
      contents: "read",
    });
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
    expect(gitleaks.env?.GITLEAKS_SHA256.split(" ")[0]).toMatch(
      /^[0-9a-f]{64}$/,
    );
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
