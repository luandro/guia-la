import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

/**
 * Static checks for .github/workflows/native-builds.yml (Phase 04, PR 04-7).
 * These pin the properties a reviewer cannot police by eye: the trigger set
 * (never pull_request_target, never per-PR push), the weekly cron, SHA-pinned
 * actions, the fail-closed EXPO_TOKEN gate as the first build step, no
 * expression interpolation inside run scripts, read-only permissions and a
 * timeout on every job.
 */

const workflowPath = join(
  import.meta.dirname,
  "..",
  "..",
  ".github",
  "workflows",
  "native-builds.yml",
);

const raw = readFileSync(workflowPath, "utf8");
const workflow = parseYaml(raw) as Record<string, unknown>;

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  if?: string;
  env?: Record<string, unknown>;
}

interface Job {
  "timeout-minutes"?: number;
  permissions?: unknown;
  if?: string;
  steps?: Step[];
  strategy?: { matrix?: unknown };
  concurrency?: unknown;
  outputs?: Record<string, unknown>;
}

const jobs = workflow.jobs as Record<string, Job>;

/** Every `uses` value in the document, with the path that declares it. */
function collectUses(node: unknown, path = "workflow"): [string, string][] {
  if (Array.isArray(node)) {
    return node.flatMap((child, index) =>
      collectUses(child, `${path}[${index}]`),
    );
  }
  if (node === null || typeof node !== "object") {
    return [];
  }

  return Object.entries(node as Record<string, unknown>).flatMap(
    ([key, value]) => {
      const here = `${path}.${key}`;
      if (key === "uses" && typeof value === "string") {
        return [[here, value] as [string, string]];
      }
      return collectUses(value, here);
    },
  );
}

function allSteps(): [string, Step][] {
  return Object.entries(jobs).flatMap(([jobName, job]) =>
    (job.steps ?? []).map(
      (step, index) => [`${jobName}[${index}]`, step] as [string, Step],
    ),
  );
}

describe("native-builds.yml triggers", () => {
  it("never uses pull_request_target", () => {
    expect(raw).not.toContain("pull_request_target");
  });

  it("triggers exactly on pull_request, schedule and workflow_dispatch", () => {
    const on = workflow.on as Record<string, unknown>;

    expect(Object.keys(on).sort()).toEqual([
      "pull_request",
      "schedule",
      "workflow_dispatch",
    ]);
  });

  it("lists the four pull_request types", () => {
    const on = workflow.on as { pull_request: { types: string[] } };

    expect([...on.pull_request.types].sort()).toEqual([
      "labeled",
      "opened",
      "reopened",
      "synchronize",
    ]);
  });

  it("schedules exactly one cron: Monday 05:17 UTC", () => {
    const on = workflow.on as { schedule: { cron: string }[] };

    // One schedule entry, pinned to the minute: a second cron is a second
    // weekly build on every platform, and the budget holds 4 or 5 a month.
    expect(on.schedule).toHaveLength(1);
    expect(on.schedule[0]?.cron).toBe("17 5 * * 1");
  });

  it("takes a platform choice on manual dispatch", () => {
    const on = workflow.on as {
      workflow_dispatch: {
        inputs: {
          platform: {
            type: string;
            default: string;
            options: string[];
          };
        };
      };
    };
    const platform = on.workflow_dispatch.inputs.platform;

    expect(platform.type).toBe("choice");
    expect(platform.default).toBe("all");
    expect([...platform.options].sort()).toEqual(["all", "android", "ios"]);
  });
});

describe("native-builds.yml build job", () => {
  it("starts with the EXPO_TOKEN fail-closed gate", () => {
    const steps = jobs.build?.steps ?? [];
    const firstRun = steps.findIndex((step) => typeof step.run === "string");
    const before = steps.slice(0, firstRun);

    // Checkout must come first: the gate is a repo script. Nothing else may
    // run before it, so a missing secret fails before any install or submit.
    expect(steps[firstRun]?.run).toContain("scripts/require-env.sh EXPO_TOKEN");
    expect(before.length).toBeGreaterThan(0);
    for (const step of before) {
      expect(step.uses).toMatch(/^actions\/checkout@/);
    }
  });

  it("takes the build matrix from the decide output", () => {
    expect(jobs.build?.strategy?.matrix).toBe(
      "${{ fromJSON(needs.decide.outputs.matrix) }}",
    );
  });

  it("publishes the matrix from the decide job", () => {
    expect(jobs.decide?.outputs?.matrix).toBe(
      "${{ steps.decide.outputs.matrix }}",
    );
  });

  it("has no per-leg RUN_LEG gate left", () => {
    // The matrix now selects the legs, so every step runs on the selected
    // legs: a leftover per-step gate would skip the build on a chosen leg.
    expect(raw).not.toContain("RUN_LEG");
    for (const [path, step] of allSteps()) {
      expect(step.if ?? "", path).not.toContain("RUN_LEG");
    }
  });
});

describe("native-builds.yml hygiene", () => {
  it("pins every action to a 40-hex SHA", () => {
    const uses = collectUses(workflow);

    expect(uses.length).toBeGreaterThan(0);
    for (const [path, value] of uses) {
      expect(value, path).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/);
    }
  });

  it("keeps expressions out of every run script", () => {
    for (const [path, step] of allSteps()) {
      if (typeof step.run === "string") {
        expect(step.run, path).not.toContain("${{");
      }
    }
  });

  it("requests contents: read only", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
  });

  it("gives every job a timeout", () => {
    for (const [name, job] of Object.entries(jobs)) {
      expect(typeof job["timeout-minutes"], name).toBe("number");
    }
  });

  it("gates the build job on the decide output", () => {
    expect(jobs.build?.if).toContain("needs.decide.outputs.build == 'true'");
  });

  it("has no workflow-level concurrency", () => {
    // A workflow-level group would serialise the decide job too, so a
    // skipped run would queue behind a running build for no reason.
    expect(workflow.concurrency).toBeUndefined();
  });

  it("serialises builds per platform without cancelling a started one", () => {
    const concurrency = jobs.build?.concurrency as {
      group: string;
      "cancel-in-progress": boolean;
    };

    // A started EAS build is billed either way: never cancel it. A pending
    // one may be replaced, and it then builds the newer commit.
    expect(concurrency.group).toContain("${{ github.ref }}");
    expect(concurrency.group).toContain("${{ matrix.platform }}");
    expect(concurrency["cancel-in-progress"]).toBe(false);
  });

  it("reads the event SHAs in the decide step, not a shell diff", () => {
    const decide = (jobs.decide?.steps ?? []).find(
      (step) => typeof step.run === "string",
    );
    const env = decide?.env ?? {};

    for (const name of [
      "BEFORE_SHA",
      "AFTER_SHA",
      "PR_BASE_SHA",
      "PR_HEAD_SHA",
    ]) {
      expect(env[name], name).toBeDefined();
    }
    expect(raw).not.toContain("Select the files changed");
  });

  it("passes the dispatch platform and the PR state to the policy", () => {
    const decide = (jobs.decide?.steps ?? []).find(
      (step) => typeof step.run === "string",
    );
    const env = decide?.env ?? {};

    expect(env.DISPATCH_PLATFORM).toBe("${{ inputs.platform }}");
    expect(env.PR_STATE).toBe("${{ github.event.pull_request.state }}");
  });

  it("never writes a fixed heredoc delimiter", () => {
    // A fixed delimiter in a run script leaks the delimiter into a path or a
    // file name and corrupts the rest of the step output; the policy reads
    // the range itself instead.
    for (const [path, step] of allSteps()) {
      if (typeof step.run === "string") {
        expect(step.run, path).not.toContain("<<");
      }
    }
  });
});
