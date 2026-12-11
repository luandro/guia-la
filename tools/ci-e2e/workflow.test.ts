import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

/**
 * Static checks for the Phase 05 PR 05-4 E2E job and PR 05-11 test-report
 * upload in ci.yml.
 *
 * Failure classes: (1) the E2E job exists but the Fast gate does not need it,
 * so a red journey merges; (2) the job is skipped or made advisory (job-level
 * `if`, `continue-on-error`); (3) an action is referenced by tag instead of a
 * pinned commit SHA; (4) the report artifact has no commit SHA in its name, so
 * a reviewer cannot tell which commit it describes; (5) the PR template or the
 * retention record forgets the report.
 */

const root = join(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(join(root, ...parts), "utf8");
const raw = read(".github", "workflows", "ci.yml");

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
  permissions?: Record<string, string>;
  "timeout-minutes"?: number;
  "continue-on-error"?: unknown;
  steps?: Step[];
}
const workflow = parseYaml(raw) as {
  permissions: Record<string, string>;
  jobs: Record<string, Job>;
};

const e2e = workflow.jobs.e2e;
const steps = e2e?.steps ?? [];
const indexOf = (match: (s: Step) => boolean) => steps.findIndex(match);

describe("ci.yml e2e job (05-4)", () => {
  it("exists with a timeout, no job-level if and no continue-on-error", () => {
    expect(e2e).toBeDefined();
    expect(e2e["timeout-minutes"]).toBeGreaterThan(0);
    expect(e2e.if).toBeUndefined();
    expect(e2e["continue-on-error"]).toBeUndefined();
    expect(raw).not.toMatch(/continue-on-error/);
  });

  it("is required through the Fast gate needs list", () => {
    expect(workflow.jobs.gate.needs).toContain("e2e");
  });

  it("has minimal permissions", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(
      e2e.permissions === undefined || e2e.permissions.contents === "read",
    ).toBe(true);
    expect(Object.values(e2e.permissions ?? {})).not.toContain("write");
    expect(Object.values(e2e.permissions ?? {})).not.toContain("write-all");
  });

  it("exports the web app before running pnpm e2e, in that order", () => {
    const exportIdx = indexOf((s) => /pnpm export:web/.test(s.run ?? ""));
    const e2eIdx = indexOf((s) => /pnpm e2e\b/.test(s.run ?? ""));
    expect(exportIdx).toBeGreaterThanOrEqual(0);
    expect(e2eIdx).toBeGreaterThan(exportIdx);
  });

  it("keys the browser cache on the resolved Playwright version, not a literal", () => {
    const cache = steps.find((s) => s.uses?.startsWith("actions/cache@"));
    const key = String(cache?.with?.key);
    expect(key).toMatch(/steps\.[a-z-]+\.outputs\.version/);
    expect(key).not.toMatch(/\d+\.\d+\.\d+/);
  });

  it("runs the Vitest results page only when dependencies installed", () => {
    const page = steps.find((s) => /test-report\.mjs/.test(s.run ?? ""));
    expect(page?.if).toMatch(/steps\.install\.outcome == 'success'/);
  });

  it("installs Chromium", () => {
    expect(
      steps.some((s) => /playwright install .*chromium/.test(s.run ?? "")),
    ).toBe(true);
  });

  it("pins every action in the job to a full commit SHA", () => {
    const uses = steps.map((s) => s.uses).filter((u): u is string => !!u);
    expect(uses.length).toBeGreaterThan(0);
    for (const u of uses) expect(u).toMatch(/@[0-9a-f]{40}( |$)/);
  });
});

describe("ci.yml test report (05-11)", () => {
  const upload = steps.find((s) =>
    s.uses?.startsWith("actions/upload-artifact@"),
  );

  it("uploads one artifact whose name carries the commit SHA", () => {
    expect(upload).toBeDefined();
    expect(String(upload?.with?.name)).toMatch(
      /^test-report-\$\{\{ github\.sha \}\}/,
    );
    expect(upload?.with?.["retention-days"]).toBeDefined();
  });

  it("uses the same upload-artifact pin as the visual job", () => {
    const visual = workflow.jobs.visual.steps?.find((s) =>
      s.uses?.startsWith("actions/upload-artifact@"),
    );
    expect(upload?.uses).toBe(visual?.uses);
  });

  it("uploads even when an earlier step failed, and never on cancel", () => {
    expect(upload?.if).toMatch(/!cancelled\(\)/);
  });

  it("builds the report before uploading and links it in the job summary", () => {
    const build = indexOf((s) =>
      /test:report|test-report\.mjs/.test(s.run ?? ""),
    );
    const upIdx = indexOf((s) => s === upload);
    const summary = indexOf((s) => /GITHUB_STEP_SUMMARY/.test(s.run ?? ""));
    expect(build).toBeGreaterThanOrEqual(0);
    expect(upIdx).toBeGreaterThan(build);
    expect(summary).toBeGreaterThan(upIdx);
    expect(JSON.stringify(steps[summary])).toMatch(/artifact-url/);
    expect(steps[summary].if).toMatch(/!cancelled\(\)/);
  });

  it("generates quarantine records and passes them to the Vitest report", () => {
    const page = steps.find((s) => s.name === "Vitest results page");
    expect(page?.run).toMatch(
      /quarantine\.mjs[^\n]*--json\s+test-report\/quarantine\.json/,
    );
    expect(page?.run).toMatch(
      /test-report\.mjs[^\n]*--quarantine\s+test-report\/quarantine\.json/,
    );
  });

  it("the PR template carries a report link line", () => {
    expect(read(".github", "PULL_REQUEST_TEMPLATE.md")).toMatch(
      /test-report-<sha>/,
    );
  });

  it("the retention record has a test-report row", () => {
    expect(read("docs", "pipeline", "retention.md")).toMatch(
      /test-report-<sha>-<attempt>/,
    );
  });
});
