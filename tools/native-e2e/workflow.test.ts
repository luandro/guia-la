import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse as parseYaml, parseAllDocuments } from "yaml";

/**
 * Static checks for .github/workflows/native-e2e.yml (Phase 05, task 8).
 * These pin the properties a reviewer cannot police by eye: the trigger set
 * (never a pull request, never a push), the single weekly cron, SHA-pinned
 * actions, no secret anywhere in the file, no expression interpolation
 * inside run scripts, read-only permissions, a timeout on every job and the
 * app environment the release build is made with.
 */

const workflowPath = join(
  import.meta.dirname,
  "..",
  "..",
  ".github",
  "workflows",
  "native-e2e.yml",
);

const raw = readFileSync(workflowPath, "utf8");
const workflow = parseYaml(raw) as Record<string, unknown>;

// The flow is the source of truth for the app id: the workflow must clear
// exactly the app Maestro launches.
const flowConfig = parseAllDocuments(
  readFileSync(
    join(import.meta.dirname, "..", "..", ".maestro", "smoke.yaml"),
    "utf8",
  ),
)[0]?.toJS() as { appId?: string } | undefined;

interface Step {
  id?: string;
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  if?: string;
  env?: Record<string, unknown>;
}

interface Job {
  "timeout-minutes"?: number;
  outputs?: Record<string, string>;
  steps?: Step[];
}

const jobs = workflow.jobs as Record<string, Job>;

function allSteps(): [string, Step][] {
  return Object.entries(jobs).flatMap(([jobName, job]) =>
    (job.steps ?? []).map(
      (step, index) => [`${jobName}[${index}]`, step] as [string, Step],
    ),
  );
}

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

describe("native-e2e.yml triggers", () => {
  it("triggers exactly on workflow_dispatch and schedule", () => {
    const on = workflow.on as Record<string, unknown>;

    expect(Object.keys(on).sort()).toEqual(["schedule", "workflow_dispatch"]);
    expect(on.pull_request).toBeUndefined();
    expect(on.pull_request_target).toBeUndefined();
    expect(on.push).toBeUndefined();
  });

  it("schedules exactly one weekly cron", () => {
    const on = workflow.on as { schedule: { cron: string }[] };

    // Never per PR or per push (review 8.4 / R6): one weekly run.
    expect(on.schedule).toHaveLength(1);
    expect(on.schedule[0]?.cron).toBe("41 6 * * 3");
    const fields = on.schedule[0]?.cron.split(/\s+/) ?? [];
    expect(fields).toHaveLength(5);
    expect(fields[4]).not.toBe("*");
  });

  it("takes a repeat count on manual dispatch, defaulting to 1", () => {
    const on = workflow.on as {
      workflow_dispatch: {
        inputs: Record<string, { type?: string; default?: string }>;
      };
    };
    const repeat = on.workflow_dispatch.inputs.repeat;

    expect(repeat).toBeDefined();
    expect(repeat?.type).toBe("string");
    expect(repeat?.default).toBe("1");
  });

  it("runs a batch of 20 on the weekly schedule", () => {
    const emulator = allSteps().find(([, step]) =>
      step.uses?.startsWith("reactivecircus/android-emulator-runner@"),
    )?.[1];

    // The schedule sets no inputs, so it falls back to 20: one batch that
    // the owner's 1-in-20 threshold can be applied to.
    expect(emulator?.env?.REPEAT).toBe("${{ inputs.repeat || '20' }}");
  });
});

describe("native-e2e.yml hygiene", () => {
  it("requests contents: read only", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
  });

  it("reads no secret anywhere", () => {
    // The build is on the runner, signed with the template's debug keystore.
    expect(raw).not.toContain("secrets.");
    expect(raw).not.toContain("EXPO_TOKEN");
    expect(raw).not.toContain("eas ");
  });

  it("pins every action to a 40-hex commit SHA", () => {
    const uses = collectUses(workflow);

    expect(uses.length).toBeGreaterThan(0);
    for (const [path, value] of uses) {
      expect(value, path).toMatch(/@[0-9a-f]{40}\b/);
    }
  });

  it("uses exactly the reviewed action pins", () => {
    const actual = [...new Set(collectUses(workflow).map(([, uses]) => uses))];
    const expected = [
      "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
      "pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115",
      "actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce",
      "actions/setup-java@d1374f8ac74474200d16ef8ecee22c7ae7a51880",
      "gradle/actions/setup-gradle@e8fca55a592a1b6a1217db26eec54c8faaf5aceb",
      "actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9",
      "actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333",
      "reactivecircus/android-emulator-runner@a421e43855164a8197daf9d8d40fe71c6996bb0d",
    ];

    expect(actual.sort()).toEqual(expected.sort());
  });

  it("gives every job a timeout of 60 minutes or less", () => {
    for (const [name, job] of Object.entries(jobs)) {
      expect(typeof job["timeout-minutes"], name).toBe("number");
      expect(job["timeout-minutes"], name).toBeLessThanOrEqual(60);
    }
  });

  it("keeps expressions out of every run script", () => {
    for (const [path, step] of allSteps()) {
      if (typeof step.run === "string") {
        expect(step.run, path).not.toContain("${{");
      }
    }
  });

  it("names every uploaded artifact with the commit SHA", () => {
    const uploads = allSteps().filter(([, step]) =>
      step.uses?.startsWith("actions/upload-artifact@"),
    );

    expect(uploads.length).toBeGreaterThan(0);
    for (const [path, step] of uploads) {
      expect(String(step.with?.name), path).toContain("${{ github.sha }}");
    }
  });

  it("builds the flagship preview app", () => {
    const prebuild = allSteps().find(([, step]) =>
      step.run?.includes("expo prebuild"),
    );

    expect(prebuild).toBeDefined();
    const env = prebuild?.[1].env ?? {};
    expect(env.APP_ENV).toBe("preview");
    expect(env.APP_VARIANT).toBe("flagship");
  });

  it("gives the Gradle build the same app env as prebuild", () => {
    const gradle = allSteps().find(([, step]) =>
      step.run?.includes("assembleRelease"),
    );

    // Gradle evaluates app.config.ts again; without this env run 50191310765
    // failed with "Missing required environment variable APP_ENV".
    expect(gradle?.[1].env?.APP_ENV).toBe("preview");
    expect(gradle?.[1].env?.APP_VARIANT).toBe("flagship");
  });

  it("composes the flagship widgets between install and prebuild", () => {
    const steps = jobs["build-android"].steps ?? [];
    const install = steps.findIndex(
      (step) => step.run === "pnpm install --frozen-lockfile",
    );
    const compose = steps.findIndex(
      (step) => step.run === "pnpm compose --profile flagship",
    );
    const prebuild = steps.findIndex((step) =>
      step.run?.includes("expo prebuild"),
    );

    // app.config.ts imports git-ignored generated widget output, so the
    // compose must run after the install and before expo reads the config.
    expect(install).toBeGreaterThan(-1);
    expect(compose).toBeGreaterThan(install);
    expect(prebuild).toBeGreaterThan(compose);
  });

  it("clears the app id the smoke flow launches", () => {
    const emulator = allSteps().find(([, step]) =>
      step.uses?.startsWith("reactivecircus/android-emulator-runner@"),
    )?.[1];

    expect(emulator).toBeDefined();
    expect(emulator?.env?.APP_ID).toBe(flowConfig?.appId);
  });

  it("exposes the uploaded APK's artifact id from the build job", () => {
    const build = jobs["build-android"];
    const uploads = (build.steps ?? []).filter((step) =>
      step.uses?.startsWith("actions/upload-artifact@"),
    );

    expect(uploads).toHaveLength(1);
    const upload = uploads[0] as Step;
    expect(upload.id).toBeTruthy();
    expect(build.outputs?.["apk-artifact-id"]).toBe(
      `\${{ steps.${upload.id}.outputs.artifact-id }}`,
    );
  });

  it("downloads the APK by artifact id, not by name", () => {
    const download = allSteps().find(([, step]) =>
      step.uses?.startsWith("actions/download-artifact@"),
    )?.[1];

    // A name keyed by run_attempt breaks "Re-run failed jobs": the build does
    // not rerun, so the emulator must ask for the id the build produced.
    expect(download?.with?.["artifact-ids"]).toBe(
      "${{ needs.build-android.outputs.apk-artifact-id }}",
    );
    expect(download?.with?.name).toBeUndefined();
    expect(download?.with?.path).toBe("${{ runner.temp }}/apk");
  });

  it("installs a pinned Maestro zip after a checksum", () => {
    const step = allSteps().find(([, candidate]) =>
      candidate.run?.includes("maestro.zip"),
    )?.[1];

    expect(step).toBeDefined();
    const run = step?.run ?? "";
    expect(run).toContain("sha256sum");
    expect(run).toContain(
      "8ec4d45b57d8fe1cabac5063fba93fe8badd1b0768a01918be2c192b28b96500",
    );
    expect(run).not.toContain("| bash");
    expect(run).not.toContain("| sh");
  });
});
