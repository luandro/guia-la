import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";
import { parse as parseYaml, parseAllDocuments } from "yaml";

import { DEFAULT_HOST, DEFAULT_PORT } from "../local-api/local-api.ts";

/**
 * Static checks for .github/workflows/native-e2e.yml (Phase 05, task 8).
 * These pin the properties a reviewer cannot police by eye: the trigger set
 * (never a pull request, never a push), the single weekly cron, SHA-pinned
 * actions, no secret anywhere in the file, no expression interpolation
 * inside run scripts, read-only permissions, a timeout on every job and the
 * app environment the release build is made with.
 *
 * M4b adds the `flow` input and what the cotijuba flow needs (the local
 * API, plain HTTP to it inside this workflow only, a video per run), plus
 * behaviour checks for the one shell step that edits the generated manifest.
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

// An absent flow must fail the tests that need it, not stop this file from
// loading: read an empty document instead.
const cotijubaPath = join(
  import.meta.dirname,
  "..",
  "..",
  ".maestro",
  "cotijuba.yaml",
);
const cotijubaFlowConfig = (
  existsSync(cotijubaPath)
    ? parseAllDocuments(readFileSync(cotijubaPath, "utf8"))[0]?.toJS()
    : undefined
) as { appId?: string } | undefined;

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

  it("parses every run script with bash", () => {
    // The check itself has to fail on a script that cannot parse.
    const broken = spawnSync("bash", ["-n"], {
      input: 'echo "a\n',
      encoding: "utf8",
    });
    expect(broken.status).not.toBe(0);

    for (const [path, step] of allSteps()) {
      if (typeof step.run !== "string") continue;
      const result = spawnSync("bash", ["-n"], {
        input: step.run,
        encoding: "utf8",
      });
      expect(result.status, `${path}: ${result.stderr}`).toBe(0);
    }
  });
});

/** The repository root, for the files the workflow builds. */
const root = join(import.meta.dirname, "..", "..");

/** What M4b adds: the flow over the five visitor features and what it needs. */
const COTIJUBA_STEP = "Run the Cotijuba flow";
const EDIT_STEP = "Allow plain HTTP to the local API in this build only";
const START_STEP = "Start the local API";
const STOP_STEP = "Stop the local API";
/** Inside the folder the job uploads, so the server's logs travel with the results. */
const LOCAL_API_DIR = "${{ runner.temp }}/native-e2e/local-api";
/** The cotijuba app reads the local API; the smoke app reads nothing, as before. */
const API_ADDRESS =
  "${{ inputs.flow == 'cotijuba' && env.LOCAL_API_URL || '' }}";

/** The one step with this exact name; the test fails if there is none. */
function stepNamed(name: string): Step {
  const matches = allSteps().filter(([, step]) => step.name === name);
  if (matches.length !== 1) {
    throw new Error(
      `expected one step named "${name}", found ${matches.length}`,
    );
  }
  return matches[0]![1];
}

/** Where a step sits in its job, or -1. */
function stepIndex(job: string, name: string): number {
  return (jobs[job]?.steps ?? []).findIndex((step) => step.name === name);
}

const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

interface StepRun {
  status: number | null;
  stdout: string;
  stderr: string;
}

/**
 * Runs a step's `run` script the way the runner does (bash --noprofile
 * --norc -eo pipefail) with the step's `env` values.
 */
function runStepScript(step: Step, env: Record<string, string>): StepRun {
  const temp = mkdtempSync(join(tmpdir(), "native-e2e-step-"));
  tempDirs.push(temp);
  const script = join(temp, "step.sh");
  writeFileSync(script, step.run ?? "", "utf8");

  const childEnv: NodeJS.ProcessEnv = { ...process.env, ...env };
  for (const key of Object.keys(childEnv)) {
    if (key.startsWith("GIT_")) delete childEnv[key];
  }

  const result = spawnSync(
    "bash",
    ["--noprofile", "--norc", "-eo", "pipefail", script],
    { env: childEnv, encoding: "utf8", timeout: 30_000 },
  );
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

describe("native-e2e.yml flow input", () => {
  it("takes a flow on manual dispatch, defaulting to smoke", () => {
    const on = workflow.on as {
      workflow_dispatch: {
        inputs: Record<
          string,
          { type?: string; default?: string; options?: string[] }
        >;
      };
    };
    const flow = on.workflow_dispatch.inputs.flow;

    // The default, and so the weekly schedule, is the measured smoke flow.
    expect(flow?.type).toBe("choice");
    expect(flow?.options).toEqual(["smoke", "cotijuba"]);
    expect(flow?.default).toBe("smoke");
  });

  it("names the local API once, where local-api.ts starts it", () => {
    expect(workflow.env).toEqual({
      LOCAL_API_URL: `http://${DEFAULT_HOST}:${DEFAULT_PORT}`,
      LOCAL_API_PORT: String(DEFAULT_PORT),
    });
  });

  it("builds with the local API address for the cotijuba flow only", () => {
    // Every step that evaluates app.config.ts gets the variable: compose,
    // prebuild and the Gradle build, which reads the config again.
    const carrying = allSteps().filter(([, step]) =>
      Object.keys(step.env ?? {}).includes("APP_API_URL"),
    );
    const names = (job: string) =>
      carrying
        .filter(([path]) => path.startsWith(`${job}[`))
        .map(([, step]) => step.name);

    expect(names("build-android")).toEqual([
      "Compose flagship widgets",
      "Prebuild the Android project",
      "Build the release APK",
    ]);
    expect(names("e2e-android")).toEqual([]);
    for (const [, step] of carrying) {
      expect(step.env?.APP_API_URL, step.name).toBe(API_ADDRESS);
    }
  });

  it("keeps the smoke run as it was, beside the cotijuba run", () => {
    const smoke = stepNamed("Run the smoke flow");
    const cotijuba = stepNamed(COTIJUBA_STEP);

    // Only a condition was added to the smoke run: it stays off when the
    // cotijuba flow is asked for.
    expect(smoke.if).toBe("${{ inputs.flow != 'cotijuba' }}");
    expect(smoke.env).toEqual({
      APK_PATH: "${{ runner.temp }}/apk/app-release.apk",
      APP_ID: flowConfig?.appId,
      REPEAT: "${{ inputs.repeat || '20' }}",
      OUT_DIR: "${{ runner.temp }}/native-e2e",
      FLOW: ".maestro/smoke.yaml",
    });
    expect(cotijuba.if).toBe("${{ inputs.flow == 'cotijuba' }}");
    // The same emulator, the same script and the same app; the flow and
    // what it needs differ.
    expect(cotijuba.uses).toBe(smoke.uses);
    expect(cotijuba.with).toEqual(smoke.with);
    expect(cotijuba.env).toEqual({
      APK_PATH: smoke.env?.APK_PATH,
      APP_ID: cotijubaFlowConfig?.appId,
      REPEAT: "${{ inputs.repeat || '1' }}",
      OUT_DIR: smoke.env?.OUT_DIR,
      FLOW: ".maestro/cotijuba.yaml",
      LOCAL_API_PORT: "${{ env.LOCAL_API_PORT }}",
      RECORD: "1",
    });
    expect(cotijuba.env?.APP_ID).toBe(flowConfig?.appId);
  });

  it("starts the local API before the cotijuba run and stops it after, even when it fails", () => {
    const start = stepNamed(START_STEP);
    const stop = stepNamed(STOP_STEP);

    expect(start.if).toBe("${{ inputs.flow == 'cotijuba' }}");
    expect(start.env).toEqual({
      LOCAL_API_DIR,
      LOCAL_API_PORT: "${{ env.LOCAL_API_PORT }}",
    });
    expect(start.run).toBe(
      'bash scripts/native-e2e/local-api.sh start "$LOCAL_API_DIR" "$LOCAL_API_PORT"',
    );
    // always(): the stop runs after a failed run too, so no server outlives
    // its job.
    expect(stop.if).toBe("${{ always() && inputs.flow == 'cotijuba' }}");
    expect(stop.env).toEqual({ LOCAL_API_DIR });
    expect(stop.run).toBe(
      'bash scripts/native-e2e/local-api.sh stop "$LOCAL_API_DIR"',
    );

    const at = (name: string) => stepIndex("e2e-android", name);
    for (const name of [START_STEP, COTIJUBA_STEP, STOP_STEP]) {
      expect(at(name), name).toBeGreaterThan(-1);
    }
    // The smoke run stays where it was, before anything the cotijuba flow adds.
    expect(at("Run the smoke flow")).toBeLessThan(at(START_STEP));
    expect(at(START_STEP)).toBeLessThan(at(COTIJUBA_STEP));
    expect(at(COTIJUBA_STEP)).toBeLessThan(at(STOP_STEP));
    // The results, the server's logs among them, are uploaded last.
    expect(at(STOP_STEP)).toBeLessThan(at("Upload the Maestro results"));
    expect(stepNamed("Upload the Maestro results").with?.path).toBe(
      "${{ runner.temp }}/native-e2e",
    );
    expect(LOCAL_API_DIR).toContain("${{ runner.temp }}/native-e2e/");
  });

  it("installs the local API's dependencies in the emulator job for cotijuba only", () => {
    const build = jobs["build-android"]?.steps ?? [];
    const sources: [string, Step | undefined][] = [
      [
        "pnpm",
        build.find((step) => step.uses?.startsWith("pnpm/action-setup@")),
      ],
      [
        "node",
        build.find((step) => step.uses?.startsWith("actions/setup-node@")),
      ],
      [
        "install",
        build.find((step) => step.run === "pnpm install --frozen-lockfile"),
      ],
    ];
    const e2e = jobs["e2e-android"]?.steps ?? [];
    const start = stepIndex("e2e-android", START_STEP);
    expect(start).toBeGreaterThan(-1);

    let previous = -1;
    for (const [label, source] of sources) {
      expect(source, label).toBeDefined();
      const at = e2e.findIndex((step) =>
        source?.uses ? step.uses === source.uses : step.run === source?.run,
      );
      expect(at, label).toBeGreaterThan(previous);
      expect(at, label).toBeLessThan(start);
      expect(e2e[at]?.uses, label).toBe(source?.uses);
      expect(e2e[at]?.with, label).toEqual(source?.with);
      expect(e2e[at]?.if, label).toBe("${{ inputs.flow == 'cotijuba' }}");
      previous = at;
    }
  });

  it("allows plain HTTP in the cotijuba build only, between prebuild and Gradle", () => {
    const edit = stepNamed(EDIT_STEP);

    expect(edit.if).toBe("${{ inputs.flow == 'cotijuba' }}");
    expect(edit.env).toEqual({
      MANIFEST: "apps/app/android/app/src/main/AndroidManifest.xml",
    });
    const prebuild = stepIndex("build-android", "Prebuild the Android project");
    const at = stepIndex("build-android", EDIT_STEP);
    const build = stepIndex("build-android", "Build the release APK");

    // prebuild writes the manifest, the build reads it.
    expect(prebuild).toBeGreaterThan(-1);
    expect(at).toBeGreaterThan(prebuild);
    expect(build).toBeGreaterThan(at);
  });

  it("never lets a shipped build allow plain HTTP", () => {
    // The allowance lives in the one workflow step above. The app config is
    // read by every build, store builds included, so it never names it.
    for (const file of [
      "apps/app/app.config.ts",
      "tools/compose/compose.mjs",
    ]) {
      expect(readFileSync(join(root, file), "utf8"), file).not.toMatch(
        /usesCleartextTraffic/i,
      );
    }
  });
});

/** What expo prebuild writes for an app: one `<application>` start tag. */
const MANIFEST = [
  '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
  '    <uses-permission android:name="android.permission.INTERNET"/>',
  "",
  '    <application android:name=".MainApplication" android:label="@string/app_name" android:allowBackup="false">',
  '        <activity android:name=".MainActivity" android:exported="true">',
  "            <intent-filter>",
  '                <data android:scheme="guiala"/>',
  "            </intent-filter>",
  "        </activity>",
  "    </application>",
  "</manifest>",
  "",
].join("\n");
const ALLOWED = '<application android:usesCleartextTraffic="true"';

/** A scratch file holding this manifest text; its path. */
function manifestHolding(text: string): string {
  const dir = mkdtempSync(join(tmpdir(), "native-e2e-manifest-"));
  tempDirs.push(dir);
  const path = join(dir, "AndroidManifest.xml");
  writeFileSync(path, text, "utf8");
  return path;
}

describe("native-e2e.yml plain HTTP edit", () => {
  const step = (): Step => stepNamed(EDIT_STEP);

  it("adds the allowance to the application tag and touches nothing else", () => {
    const path = manifestHolding(MANIFEST);

    const result = runStepScript(step(), { MANIFEST: path });

    expect(result.status).toBe(0);
    expect(readFileSync(path, "utf8")).toBe(
      MANIFEST.replace("<application ", `${ALLOWED} `),
    );
    expect(result.stdout).toContain(ALLOWED);
  });

  it("fails naming the file when the manifest is not there", () => {
    const dir = mkdtempSync(join(tmpdir(), "native-e2e-none-"));
    tempDirs.push(dir);
    const path = join(dir, "AndroidManifest.xml");

    const result = runStepScript(step(), { MANIFEST: path });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("does not exist");
    expect(result.stderr).toContain(path);
  });

  it.each([true, false])(
    "refuses a manifest that already sets usesCleartextTraffic to %s",
    (value) => {
      const path = manifestHolding(
        MANIFEST.replace(
          "<application ",
          `<application android:usesCleartextTraffic="${value}" `,
        ),
      );

      const result = runStepScript(step(), { MANIFEST: path });

      // The allowance must be this step's alone: a template or a plugin
      // that sets it would reach every build.
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        "already sets android:usesCleartextTraffic",
      );
    },
  );

  it.each([0, 2])(
    "fails when the manifest has %i application tags",
    (count) => {
      const application = [
        '    <application android:name=".MainApplication">',
        '        <activity android:name=".MainActivity" android:exported="true"/>',
        "    </application>",
      ].join("\n");
      const path = manifestHolding(
        [
          '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
          ...Array.from({ length: count }, () => application),
          "</manifest>",
          "",
        ].join("\n"),
      );

      const result = runStepScript(step(), { MANIFEST: path });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("expected exactly one <application> tag");
      expect(result.stderr).toContain(`found ${count}`);
      expect(readFileSync(path, "utf8")).not.toContain("usesCleartextTraffic");
    },
  );

  it("fails when the edit does not reach the application tag", () => {
    // A tag that is not followed by a space or a bracket on its own line
    // is left alone, and the step says so instead of passing.
    const path = manifestHolding(
      MANIFEST.replace(
        '    <application android:name=".MainApplication" android:label="@string/app_name" android:allowBackup="false">',
        '    <application\n        android:name=".MainApplication">',
      ),
    );

    const result = runStepScript(step(), { MANIFEST: path });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("did not reach the <application> tag");
    expect(readFileSync(path, "utf8")).not.toContain("usesCleartextTraffic");
  });
});
