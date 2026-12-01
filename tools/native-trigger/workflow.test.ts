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

  it("schedules one weekly cron on Monday", () => {
    const on = workflow.on as { schedule: { cron: string }[] };

    expect(on.schedule).toHaveLength(1);
    const cron = on.schedule[0]?.cron ?? "";
    const fields = cron.split(/\s+/);

    expect(fields).toHaveLength(5);
    expect(fields[4]).toMatch(/^\d$/);
    expect(["0", "1"]).toContain(fields[4]);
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

  it("builds an Android device profile and an iOS simulator profile", () => {
    const matrix = jobs.build?.strategy?.matrix as {
      include: { platform: string; profile: string }[];
    };

    expect(matrix.include).toEqual([
      { platform: "android", profile: "development" },
      { platform: "ios", profile: "development-simulator" },
    ]);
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

  it("serialises builds without cancelling a started one", () => {
    const concurrency = workflow.concurrency as {
      "cancel-in-progress": boolean;
    };

    expect(concurrency["cancel-in-progress"]).toBe(false);
  });
});
