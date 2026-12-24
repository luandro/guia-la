import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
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
 * Static checks for .github/workflows/native-e2e-ios.yml (M4a), the iOS twin
 * of native-e2e.yml, plus behaviour checks for the short shell steps that
 * read names from the build tree. They pin the properties a reviewer cannot
 * police by eye: the trigger set (manual dispatch only), SHA-pinned actions,
 * no secret anywhere in the file, no expression interpolation inside run
 * scripts, read-only permissions, a timeout on the job, the app environment
 * every step that evaluates app.config.ts gets, and names that are read from
 * the tree instead of guessed.
 *
 * M4b adds the `flow` input and what the cotijuba flow needs (the local API,
 * whose plain HTTP iOS lets through only with the plist's say-so), plus the
 * behaviour of the step that checks that plist.
 */

const workflowPath = join(
  import.meta.dirname,
  "..",
  "..",
  ".github",
  "workflows",
  "native-e2e-ios.yml",
);

// An absent workflow must fail every test below, not stop this file from
// loading: read an empty document instead.
const raw = existsSync(workflowPath) ? readFileSync(workflowPath, "utf8") : "";
const workflow = (parseYaml(raw) ?? {}) as Record<string, unknown>;

// The flow is the source of truth for the app id: the workflow must
// uninstall and reinstall exactly the app Maestro launches.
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
  if?: string;
  "working-directory"?: string;
  with?: Record<string, unknown>;
  env?: Record<string, unknown>;
}

interface Job {
  name?: string;
  "runs-on"?: string;
  "timeout-minutes"?: number;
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

function stepIndex(name: string): number {
  return (jobs["e2e-ios"]?.steps ?? []).findIndex((step) => step.name === name);
}

const tempDirs: string[] = [];

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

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

function writeExecutable(path: string, content: string): void {
  writeFileSync(path, content, "utf8");
  chmodSync(path, 0o755);
}

interface StepRun {
  status: number | null;
  stdout: string;
  stderr: string;
  /** Lines the script appended to $GITHUB_OUTPUT. */
  output: Record<string, string>;
}

/**
 * Runs a step's `run` script the way the runner does (bash --noprofile
 * --norc -eo pipefail) with `stubs` on PATH and the step's `env` values.
 */
function runStepScript(
  step: Step,
  env: Record<string, string>,
  stubs: Record<string, string> = {},
): StepRun {
  const temp = mkdtempSync(join(tmpdir(), "native-e2e-ios-step-"));
  tempDirs.push(temp);
  const bin = join(temp, "bin");
  mkdirSync(bin);
  for (const [name, content] of Object.entries(stubs)) {
    writeExecutable(join(bin, name), content);
  }
  const script = join(temp, "step.sh");
  writeFileSync(script, step.run ?? "", "utf8");
  const outputFile = join(temp, "output");
  writeFileSync(outputFile, "", "utf8");

  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH ?? ""}`,
    GITHUB_OUTPUT: outputFile,
    ...env,
  };
  for (const key of Object.keys(childEnv)) {
    if (key.startsWith("GIT_")) delete childEnv[key];
  }

  const result = spawnSync(
    "bash",
    ["--noprofile", "--norc", "-eo", "pipefail", script],
    { env: childEnv, encoding: "utf8", timeout: 30_000 },
  );

  const output: Record<string, string> = {};
  for (const line of readFileSync(outputFile, "utf8").split("\n")) {
    const equals = line.indexOf("=");
    if (equals > 0) output[line.slice(0, equals)] = line.slice(equals + 1);
  }
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
    output,
  };
}

describe("native-e2e-ios.yml triggers", () => {
  it("triggers on workflow_dispatch only", () => {
    const on = workflow.on as Record<string, unknown>;

    expect(Object.keys(on)).toEqual(["workflow_dispatch"]);
    expect(on.pull_request).toBeUndefined();
    expect(on.pull_request_target).toBeUndefined();
    expect(on.push).toBeUndefined();
    // No schedule until an iOS measurement says the run is worth one.
    expect(on.schedule).toBeUndefined();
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

  it("passes the repeat count to the script", () => {
    expect(stepNamed("Run the smoke flow").env?.REPEAT).toBe(
      "${{ inputs.repeat || '1' }}",
    );
  });
});

describe("native-e2e-ios.yml hygiene", () => {
  it("requests contents: read only", () => {
    expect(workflow.permissions).toEqual({ contents: "read" });
  });

  it("reads no secret anywhere", () => {
    // The simulator build is unsigned and runs on the runner. An empty file
    // has no secret either, so the file has to be there.
    expect(raw.length).toBeGreaterThan(0);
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

  it("uses only the action pins native-e2e.yml already reviewed", () => {
    const actual = [...new Set(collectUses(workflow).map(([, uses]) => uses))];
    // One job builds and runs, so nothing is handed between jobs and no
    // download step is needed.
    const expected = [
      "actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
      "pnpm/action-setup@73e46992e05b19abd31f2f3c20e0e7370d762115",
      "actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce",
      "actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9",
    ];

    expect(actual.sort()).toEqual(expected.sort());
  });

  it("runs one job on the arm64 macOS runner, with a timeout", () => {
    expect(Object.keys(jobs)).toEqual(["e2e-ios"]);
    expect(jobs["e2e-ios"]?.["runs-on"]).toBe("macos-26");
    const timeout = jobs["e2e-ios"]?.["timeout-minutes"];
    expect(typeof timeout).toBe("number");
    expect(timeout).toBeLessThanOrEqual(90);
  });

  it("keeps expressions out of every run script", () => {
    for (const [path, step] of allSteps()) {
      if (typeof step.run === "string") {
        expect(step.run, path).not.toContain("${{");
      }
    }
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

  it("checks out without keeping credentials", () => {
    const checkout = allSteps().find(([, step]) =>
      step.uses?.startsWith("actions/checkout@"),
    )?.[1];

    expect(checkout?.with?.["persist-credentials"]).toBe(false);
  });

  it("names every uploaded artifact with the commit SHA", () => {
    const uploads = allSteps().filter(([, step]) =>
      step.uses?.startsWith("actions/upload-artifact@"),
    );

    expect(uploads).toHaveLength(2);
    for (const [path, step] of uploads) {
      expect(String(step.with?.name), path).toContain("${{ github.sha }}");
    }
  });

  it("uploads the results even when the flow fails", () => {
    const upload = stepNamed("Upload the Maestro results");

    expect(upload.if).toBe("always()");
    expect(upload.with?.name).toBe(
      "native-e2e-ios-${{ github.sha }}-${{ github.run_attempt }}",
    );
    expect(upload.with?.path).toBe("${{ runner.temp }}/native-e2e");
    expect(upload.with?.["retention-days"]).toBe(14);
    expect(upload.with?.["if-no-files-found"]).toBe("warn");
    // It is the last step, so nothing can fail after it ran.
    const steps = jobs["e2e-ios"]?.steps ?? [];
    expect(steps[steps.length - 1]).toBe(upload);
  });

  it("uploads the zipped app as an artifact that has to exist", () => {
    const upload = stepNamed("Upload the simulator app");

    expect(upload.with?.name).toBe(
      "native-e2e-ios-app-${{ github.sha }}-${{ github.run_attempt }}",
    );
    expect(upload.with?.path).toBe("${{ steps.app.outputs.zip-path }}");
    expect(upload.with?.["retention-days"]).toBe(7);
    expect(upload.with?.["if-no-files-found"]).toBe("error");
  });
});

describe("native-e2e-ios.yml build", () => {
  it("composes the flagship widgets between install and prebuild", () => {
    const install = stepIndex("Install dependencies");
    const compose = stepIndex("Compose flagship widgets");
    const prebuild = stepIndex("Prebuild the iOS project");

    // app.config.ts imports git-ignored generated widget output, so the
    // compose must run after the install and before expo reads the config.
    expect(stepNamed("Install dependencies").run).toBe(
      "pnpm install --frozen-lockfile",
    );
    expect(stepNamed("Compose flagship widgets").run).toBe(
      "pnpm compose --profile flagship",
    );
    expect(install).toBeGreaterThan(-1);
    expect(compose).toBeGreaterThan(install);
    expect(prebuild).toBeGreaterThan(compose);
  });

  it("prebuilds iOS for the flagship preview app, pods left to the next step", () => {
    const prebuild = stepNamed("Prebuild the iOS project");

    expect(prebuild["working-directory"]).toBe("apps/app");
    expect(prebuild.run).toContain("expo prebuild --platform ios --no-install");
    expect(prebuild.env?.APP_ENV).toBe("preview");
    expect(prebuild.env?.APP_VARIANT).toBe("flagship");
  });

  it("installs the pods right after prebuild", () => {
    const pods = stepNamed("Install the CocoaPods dependencies");

    expect(pods.run).toBe("pod install");
    expect(pods["working-directory"]).toBe("apps/app/ios");
    // The Expo Podfile runs expo-modules-autolinking through node. Give the
    // step the same app env as prebuild, so an evaluated app.config.ts
    // cannot fail it.
    expect(pods.env?.APP_ENV).toBe("preview");
    expect(pods.env?.APP_VARIANT).toBe("flagship");
    expect(stepIndex("Install the CocoaPods dependencies")).toBe(
      stepIndex("Prebuild the iOS project") + 1,
    );
  });

  it("prints the Xcode version before the build", () => {
    expect(stepNamed("Print the Xcode version").run).toBe(
      "xcodebuild -version",
    );
    expect(stepIndex("Print the Xcode version")).toBeLessThan(
      stepIndex("Build the app for the simulator"),
    );
  });

  it("builds a Release simulator app for arm64 without signing", () => {
    const build = stepNamed("Build the app for the simulator").run ?? "";

    // A Release build embeds the JS bundle, so no Metro server is needed.
    for (const argument of [
      "-configuration Release",
      "-sdk iphonesimulator",
      "-destination",
      "generic/platform=iOS Simulator",
      "ARCHS=arm64",
      "CODE_SIGNING_ALLOWED=NO",
      "build",
    ]) {
      expect(build).toContain(argument);
    }
    // The app goes to a folder the next step can name, not to the default
    // DerivedData of the runner user.
    expect(build).toContain('-derivedDataPath "$DERIVED_DATA"');
    expect(build).not.toContain("CODE_SIGN_IDENTITY");
    expect(build).not.toContain("archive");
  });

  it("gives xcodebuild the same app env as prebuild", () => {
    const env = stepNamed("Build the app for the simulator").env ?? {};

    // The bundle phase runs expo export:embed, which evaluates app.config.ts
    // again; without this env it throws on the missing APP_ENV.
    expect(env.APP_ENV).toBe("preview");
    expect(env.APP_VARIANT).toBe("flagship");
    expect(env.DERIVED_DATA).toBe("${{ runner.temp }}/derived-data");
  });

  it("takes the workspace and the scheme from the tree, not from a literal", () => {
    const env = stepNamed("Build the app for the simulator").env ?? {};

    expect(env.WORKSPACE).toBe("${{ steps.project.outputs.workspace }}");
    expect(env.SCHEME).toBe("${{ steps.project.outputs.scheme }}");
    expect(stepNamed("Build the app for the simulator").run).toContain(
      '-workspace "$WORKSPACE"',
    );
    expect(stepNamed("Build the app for the simulator").run).toContain(
      '-scheme "$SCHEME"',
    );
    // The names come from prebuild and the app name; the file must not
    // repeat them.
    expect(raw).not.toContain("guia.la.xcworkspace");
    expect(raw).not.toContain("guia.la.xcodeproj");
  });

  it("installs a pinned Maestro zip after a checksum", () => {
    const step = allSteps().find(([, candidate]) =>
      candidate.run?.includes("maestro.zip"),
    )?.[1];

    expect(step?.name).toBe("Install Maestro");
    const run = step?.run ?? "";
    const written = run.indexOf("maestro.zip.sha256");
    const checked = run.indexOf("--check");
    const unzipped = run.indexOf("unzip");

    // macOS ships no sha256sum: shasum reads the same "<sha256>  <file>"
    // line format.
    expect(run).toContain("shasum -a 256 --check");
    expect(run).toContain(
      "8ec4d45b57d8fe1cabac5063fba93fe8badd1b0768a01918be2c192b28b96500",
    );
    expect(written).toBeGreaterThan(-1);
    expect(checked).toBeGreaterThan(written);
    expect(unzipped).toBeGreaterThan(checked);
    expect(run).not.toContain("| bash");
    expect(run).not.toContain("| sh");
    expect(run).toContain('>> "$GITHUB_PATH"');
    expect(stepIndex("Install Maestro")).toBeLessThan(
      stepIndex("Run the smoke flow"),
    );
  });

  it("gives Maestro the Java 17 of the runner image", () => {
    const run = stepNamed("Install Maestro").run ?? "";

    // Maestro needs Java. The variable the image exports is checked before
    // it is handed on, so an empty JAVA_HOME cannot reach the next step.
    expect(run).toContain('"${JAVA_HOME_17_arm64:-}"');
    expect(run).toContain(
      'echo "JAVA_HOME=$JAVA_HOME_17_arm64" >> "$GITHUB_ENV"',
    );
    expect(run.indexOf("GITHUB_ENV")).toBeGreaterThan(
      run.indexOf("JAVA_HOME_17_arm64:-"),
    );
  });

  it("hands the built app and the flow's app id to the script", () => {
    const step = stepNamed("Run the smoke flow");

    expect(step.run).toBe("bash scripts/native-e2e/run-flows-ios.sh");
    expect(step.env?.APP_PATH).toBe("${{ steps.app.outputs.app-path }}");
    expect(step.env?.APP_ID).toBe(flowConfig?.appId);
    expect(step.env?.OUT_DIR).toBe("${{ runner.temp }}/native-e2e");
    expect(step.env?.FLOW).toBe(".maestro/smoke.yaml");
    expect(stepIndex("Run the smoke flow")).toBeGreaterThan(
      stepIndex("Upload the simulator app"),
    );
  });
});

/** ditto logs its arguments and creates the archive it is told to write. */
const dittoStub = [
  "#!/usr/bin/env bash",
  `printf '%s\\n' "$*" >> "$STUB_DITTO_LOG"`,
  // The archive is the last argument.
  'touch "${!#}"',
  "",
].join("\n");

/** A scratch apps/app/ios holding these directories. */
function iosDirWith(...names: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "native-e2e-ios-tree-"));
  tempDirs.push(dir);
  for (const name of names) {
    mkdirSync(join(dir, name));
  }
  return dir;
}

describe("native-e2e-ios.yml workspace discovery", () => {
  const step = (): Step => stepNamed("Find the workspace and scheme");

  it("takes the scheme from the single workspace, dots included", () => {
    const dir = iosDirWith("guia.la.xcworkspace", "Pods");
    const result = runStepScript(step(), { IOS_DIR: dir });

    expect(result.status).toBe(0);
    // The scheme is the workspace name minus its suffix only: the app name
    // itself holds a dot.
    expect(result.output).toEqual({
      workspace: join(dir, "guia.la.xcworkspace"),
      scheme: "guia.la",
    });
    expect(result.stdout).toContain(join(dir, "guia.la.xcworkspace"));
    expect(result.stdout).toContain("guia.la");
  });

  it.each([0, 2])(
    "fails with a clear message when it finds %i workspaces",
    (count) => {
      const names = count === 0 ? [] : ["One.xcworkspace", "Two.xcworkspace"];
      const dir = iosDirWith(...names);
      const result = runStepScript(step(), { IOS_DIR: dir });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("exactly one .xcworkspace");
      expect(result.stderr).toContain(`found ${count}`);
      expect(result.stderr).toContain(dir);
      for (const name of names) {
        expect(result.stderr).toContain(name);
      }
      expect(result.output).toEqual({});
    },
  );

  it("ignores a file that is only named like a workspace", () => {
    const dir = iosDirWith("guia.la.xcworkspace");
    writeFileSync(join(dir, "notes.xcworkspace"), "", "utf8");
    const result = runStepScript(step(), { IOS_DIR: dir });

    expect(result.status).toBe(0);
    expect(result.output.scheme).toBe("guia.la");
  });
});

describe("native-e2e-ios.yml app packaging", () => {
  it("looks for the app where the build put it", () => {
    const zip = stepNamed("Zip the app");

    expect(zip.id).toBe("app");
    expect(zip.env?.PRODUCTS_DIR).toBe(
      "${{ runner.temp }}/derived-data/Build/Products/Release-iphonesimulator",
    );
    expect(zip.env?.APP_ZIP).toBe("${{ runner.temp }}/simulator-app.zip");
  });

  it("zips the single app bundle and reports both paths", () => {
    const temp = mkdtempSync(join(tmpdir(), "native-e2e-ios-app-"));
    tempDirs.push(temp);
    const products = join(temp, "Release-iphonesimulator");
    const app = join(products, "guia.la.app");
    mkdirSync(app, { recursive: true });
    const dittoLog = join(temp, "ditto-calls");
    const zip = join(temp, "simulator-app.zip");
    const result = runStepScript(
      stepNamed("Zip the app"),
      { PRODUCTS_DIR: products, APP_ZIP: zip, STUB_DITTO_LOG: dittoLog },
      { ditto: dittoStub },
    );

    expect(result.status).toBe(0);
    // ditto keeps the symlinks and permissions a simulator bundle needs.
    expect(readFileSync(dittoLog, "utf8")).toBe(
      `-c -k --sequesterRsrc --keepParent ${app} ${zip}\n`,
    );
    expect(existsSync(zip)).toBe(true);
    expect(result.output).toEqual({ "app-path": app, "zip-path": zip });
  });

  it("fails with a clear message when the build output holds two apps", () => {
    const temp = mkdtempSync(join(tmpdir(), "native-e2e-ios-app-"));
    tempDirs.push(temp);
    const products = join(temp, "Release-iphonesimulator");
    mkdirSync(products, { recursive: true });
    mkdirSync(join(products, "One.app"));
    mkdirSync(join(products, "Two.app"));
    const dittoLog = join(temp, "ditto-calls");
    const result = runStepScript(
      stepNamed("Zip the app"),
      {
        PRODUCTS_DIR: products,
        APP_ZIP: join(temp, "simulator-app.zip"),
        STUB_DITTO_LOG: dittoLog,
      },
      { ditto: dittoStub },
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("exactly one .app");
    expect(result.stderr).toContain("found 2");
    expect(result.stderr).toContain("One.app");
    expect(result.stderr).toContain("Two.app");
    expect(result.output).toEqual({});
    expect(existsSync(dittoLog)).toBe(false);
  });
});

/** What M4b adds: the flow over the five visitor features and what it needs. */
const COTIJUBA_STEP = "Run the Cotijuba flow";
const CHECK_STEP = "Check that the app may reach the local API";
const START_STEP = "Start the local API";
const STOP_STEP = "Stop the local API";
/** Inside the folder the job uploads, so the server's logs travel with the results. */
const LOCAL_API_DIR = "${{ runner.temp }}/native-e2e/local-api";
/** The cotijuba app reads the local API; the smoke app reads nothing, as before. */
const API_ADDRESS =
  "${{ inputs.flow == 'cotijuba' && env.LOCAL_API_URL || '' }}";

describe("native-e2e-ios.yml flow input", () => {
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
    // prebuild, the pods (the Podfile runs autolinking through node) and
    // the build (its bundle phase runs expo export:embed).
    const carrying = allSteps().filter(([, step]) =>
      Object.keys(step.env ?? {}).includes("APP_API_URL"),
    );
    expect(carrying.map(([, step]) => step.name)).toEqual([
      "Compose flagship widgets",
      "Prebuild the iOS project",
      "Install the CocoaPods dependencies",
      "Build the app for the simulator",
    ]);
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
    expect(smoke.run).toBe("bash scripts/native-e2e/run-flows-ios.sh");
    expect(smoke.env).toEqual({
      APP_PATH: "${{ steps.app.outputs.app-path }}",
      APP_ID: flowConfig?.appId,
      REPEAT: "${{ inputs.repeat || '1' }}",
      OUT_DIR: "${{ runner.temp }}/native-e2e",
      FLOW: ".maestro/smoke.yaml",
    });
    expect(cotijuba.if).toBe("${{ inputs.flow == 'cotijuba' }}");
    // The same script, the same app, a video per run as before. The
    // simulator shares the runner's loopback, so nothing is reversed into
    // it and the app reaches the local API by its own address.
    expect(cotijuba.run).toBe(smoke.run);
    expect(cotijuba.env).toEqual({
      APP_PATH: smoke.env?.APP_PATH,
      APP_ID: cotijubaFlowConfig?.appId,
      REPEAT: smoke.env?.REPEAT,
      OUT_DIR: smoke.env?.OUT_DIR,
      FLOW: ".maestro/cotijuba.yaml",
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

    // The smoke run stays where it was, before anything the cotijuba flow
    // adds; the results are still uploaded last.
    expect(stepIndex("Run the smoke flow")).toBeLessThan(stepIndex(START_STEP));
    expect(stepIndex(START_STEP)).toBeLessThan(stepIndex(COTIJUBA_STEP));
    expect(stepIndex(COTIJUBA_STEP)).toBeLessThan(stepIndex(STOP_STEP));
    expect(stepIndex(STOP_STEP)).toBeLessThan(
      stepIndex("Upload the Maestro results"),
    );
    expect(LOCAL_API_DIR).toContain("${{ runner.temp }}/native-e2e/");
  });

  it("checks that the app may reach the local API before the build, for the cotijuba flow only", () => {
    const check = stepNamed(CHECK_STEP);

    expect(check.if).toBe("${{ inputs.flow == 'cotijuba' }}");
    expect(check.env).toEqual({ IOS_DIR: "apps/app/ios" });
    // prebuild wrote the plist; the check comes before the minutes that
    // the build costs.
    expect(stepIndex("Prebuild the iOS project")).toBeLessThan(
      stepIndex(CHECK_STEP),
    );
    expect(stepIndex(CHECK_STEP)).toBeLessThan(
      stepIndex("Build the app for the simulator"),
    );
  });
});

/** An Info.plist as prebuild writes it, with this transport security block. */
function infoPlist(security: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<plist version="1.0">',
    "<dict>",
    "\t<key>CFBundleDisplayName</key>",
    "\t<string>guia.la</string>",
    "\t<key>CFBundleIdentifier</key>",
    "\t<string>la.guia.app.preview</string>",
    ...(security === ""
      ? []
      : [
          "\t<key>NSAppTransportSecurity</key>",
          "\t<dict>",
          ...security.split("\n"),
          "\t</dict>",
        ]),
    "\t<key>CFBundleURLTypes</key>",
    "\t<array/>",
    "</dict>",
    "</plist>",
    "",
  ].join("\n");
}

/** The block that lets an app read plain HTTP on the local network. */
const ALLOWS_LOCAL =
  "\t<key>NSAllowsArbitraryLoads</key>\n\t<false/>\n\t<key>NSAllowsLocalNetworking</key>\n\t<true/>";

/** A scratch apps/app/ios holding one app folder with this Info.plist. */
function iosDirWithPlist(
  ...plists: [appName: string, content: string][]
): string {
  const dir = mkdtempSync(join(tmpdir(), "native-e2e-ios-plist-"));
  tempDirs.push(dir);
  for (const [appName, content] of plists) {
    const appDir = join(dir, appName);
    mkdirSync(appDir, { recursive: true });
    writeFileSync(join(appDir, "Info.plist"), content, "utf8");
  }
  return dir;
}

describe("native-e2e-ios.yml local networking check", () => {
  const step = (): Step => stepNamed(CHECK_STEP);

  it("passes when the generated Info.plist allows local networking", () => {
    const dir = iosDirWithPlist(["guia.la", infoPlist(ALLOWS_LOCAL)]);
    const plist = join(dir, "guia.la", "Info.plist");

    const result = runStepScript(step(), { IOS_DIR: dir });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(plist);
    // It is a check: the plist is read, never written.
    expect(readFileSync(plist, "utf8")).toBe(infoPlist(ALLOWS_LOCAL));
  });

  it.each([
    [
      "the key is false",
      "\t<key>NSAllowsArbitraryLoads</key>\n\t<false/>\n\t<key>NSAllowsLocalNetworking</key>\n\t<false/>",
    ],
    ["the key is absent", "\t<key>NSAllowsArbitraryLoads</key>\n\t<false/>"],
    ["there is no transport security block", ""],
  ])("fails naming the file and the key when %s", (_, security) => {
    const dir = iosDirWithPlist(["guia.la", infoPlist(security)]);
    const plist = join(dir, "guia.la", "Info.plist");

    const result = runStepScript(step(), { IOS_DIR: dir });

    // The flow would read the local API over plain HTTP and fail hours
    // later on its timeouts: fail here, before the build.
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("does not allow local networking");
    expect(result.stderr).toContain(plist);
    expect(result.stderr).toContain("NSAllowsLocalNetworking");
  });

  it.each([0, 2])(
    "fails with a clear message when it finds %i Info.plist files",
    (count) => {
      const plists: [appName: string, content: string][] =
        count === 0
          ? []
          : [
              ["One", infoPlist(ALLOWS_LOCAL)],
              ["Two", infoPlist(ALLOWS_LOCAL)],
            ];
      const dir = iosDirWithPlist(...plists);

      const result = runStepScript(step(), { IOS_DIR: dir });

      expect(result.status).toBe(1);
      expect(result.stderr).toContain("exactly one app Info.plist");
      expect(result.stderr).toContain(`found ${count}`);
      expect(result.stderr).toContain(dir);
      if (count === 2) {
        expect(result.stderr).toContain("One");
        expect(result.stderr).toContain("Two");
      }
    },
  );
});
