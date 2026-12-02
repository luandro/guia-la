import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

/**
 * Static checks for .github/workflows/budget-alert.yml (Phase 04, PR 04-8):
 * the trigger set, least-privilege permissions, SHA-pinned actions, no
 * expression inside a run script, and a dry-run default for manual runs.
 */

const raw = readFileSync(
  join(
    import.meta.dirname,
    "..",
    "..",
    ".github",
    "workflows",
    "budget-alert.yml",
  ),
  "utf8",
);
const workflow = parseYaml(raw) as Record<string, unknown>;

interface Step {
  if?: string;
  uses?: string;
  run?: string;
  env?: Record<string, unknown>;
}

interface Job {
  "timeout-minutes"?: number;
  permissions?: Record<string, string>;
  steps?: Step[];
}

const jobs = workflow.jobs as Record<string, Job>;

describe("budget-alert.yml", () => {
  it("triggers only on a schedule and a manual dispatch", () => {
    const on = workflow.on as Record<string, unknown>;
    expect(Object.keys(on).sort()).toEqual(["schedule", "workflow_dispatch"]);
  });

  it("defaults a manual run to a dry run", () => {
    const dispatch = (workflow.on as Record<string, unknown>)
      .workflow_dispatch as {
      inputs: Record<string, { default?: unknown }>;
    };
    expect(dispatch.inputs.dry_run?.default).toBe(true);
  });

  it("grants nothing at the top and only what the job needs", () => {
    expect(workflow.permissions).toEqual({});
    for (const job of Object.values(jobs)) {
      expect(job.permissions).toEqual({
        actions: "read",
        contents: "read",
        issues: "write",
      });
    }
  });

  it("sets a timeout on every job", () => {
    for (const job of Object.values(jobs)) {
      expect(job["timeout-minutes"]).toBeGreaterThan(0);
    }
  });

  it("pins every action to a full commit SHA", () => {
    for (const job of Object.values(jobs)) {
      for (const step of job.steps ?? []) {
        if (step.uses !== undefined) {
          expect(step.uses).toMatch(/@[0-9a-f]{40}$/);
        }
      }
    }
  });

  it("never interpolates an expression inside a run script", () => {
    for (const job of Object.values(jobs)) {
      for (const step of job.steps ?? []) {
        expect(step.run ?? "").not.toContain("${{");
      }
    }
  });

  it("never runs two counts at once, so one month cannot get two issues", () => {
    expect(workflow.concurrency).toEqual({
      group: "budget-alert",
      "cancel-in-progress": false,
    });
  });

  it("writes nothing to the repository on a dry run", () => {
    const label = Object.values(jobs)
      .flatMap((job) => job.steps ?? [])
      .find((step) => (step.run ?? "").startsWith("gh label create"));
    expect(label?.if).toBe(
      "github.event_name != 'workflow_dispatch' || !inputs.dry_run",
    );
  });

  it("runs the budget counter", () => {
    const runs = Object.values(jobs).flatMap((job) =>
      (job.steps ?? []).map((step) => step.run ?? ""),
    );
    expect(runs).toContain("node tools/budget-alert/budget.mjs");
  });
});
