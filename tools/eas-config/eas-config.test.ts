import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

import { appEnvSchema, appVariantSchema } from "../../apps/app/src/config/env";

/**
 * Static checks for the EAS build profiles (apps/app/eas.json) and the Expo
 * Workflows definitions (apps/app/.eas/workflows/*.yml). They catch the
 * mistakes a reviewer cannot see in a diff: an env value outside the app's
 * enums, a secret-named env key, a workflow that builds per PR, or a workflow
 * that names a profile eas.json does not define.
 */

const repoRoot = join(import.meta.dirname, "..", "..");
const easJsonPath = join(repoRoot, "apps", "app", "eas.json");
const workflowsDir = join(repoRoot, "apps", "app", ".eas", "workflows");

interface BuildProfile {
  extends?: string;
  developmentClient?: boolean;
  env?: Record<string, string>;
  ios?: { simulator?: boolean };
  android?: { buildType?: string };
  credentialsSource?: string;
}

interface EasConfig {
  build: Record<string, BuildProfile>;
}

function readEasConfig(): EasConfig {
  return JSON.parse(readFileSync(easJsonPath, "utf8")) as EasConfig;
}

const easConfig = readEasConfig();
const profiles = easConfig.build;

/** Resolve an `extends` chain (depth <= 5 per the EAS schema). */
function resolveProfile(name: string, seen: string[] = []): BuildProfile {
  if (seen.includes(name)) {
    throw new Error(`eas.json profile cycle: ${[...seen, name].join(" -> ")}`);
  }
  const profile = profiles[name];
  if (profile === undefined) {
    throw new Error(`eas.json has no build profile named ${name}`);
  }
  if (profile.extends === undefined) {
    return profile;
  }
  const base = resolveProfile(profile.extends, [...seen, name]);
  return {
    ...base,
    ...profile,
    env: { ...base.env, ...profile.env },
    ios: { ...base.ios, ...profile.ios },
    android: { ...base.android, ...profile.android },
  };
}

const secretLikeKey = /(SECRET|TOKEN|PASSWORD|KEY)/;
const allowedAppEnv = new Set<string>(appEnvSchema.options);
const allowedAppVariant = new Set<string>(appVariantSchema.options);

describe("apps/app/eas.json build profiles", () => {
  it("defines at least the development and preview profiles", () => {
    expect(Object.keys(profiles)).toEqual(
      expect.arrayContaining([
        "development",
        "development-simulator",
        "preview",
        "preview-simulator",
        "production",
      ]),
    );
  });

  it("resolves every profile's env to the app's allowed enums", () => {
    for (const name of Object.keys(profiles)) {
      const env = resolveProfile(name).env ?? {};
      expect(allowedAppEnv, `${name}.env.APP_ENV`).toContain(env.APP_ENV);
      expect(allowedAppVariant, `${name}.env.APP_VARIANT`).toContain(
        env.APP_VARIANT,
      );
    }
  });

  it("uses no secret-looking env key in any profile", () => {
    for (const name of Object.keys(profiles)) {
      const env = resolveProfile(name).env ?? {};
      for (const key of Object.keys(env)) {
        expect(key, `${name}.env.${key}`).not.toMatch(secretLikeKey);
      }
    }
  });

  it("marks the simulator profiles as iOS simulator builds", () => {
    expect(resolveProfile("development-simulator").ios?.simulator).toBe(true);
    expect(resolveProfile("preview-simulator").ios?.simulator).toBe(true);
  });

  it("builds preview Android as an APK", () => {
    expect(resolveProfile("preview").android?.buildType).toBe("apk");
  });

  it("never uses local credentials", () => {
    for (const name of Object.keys(profiles)) {
      expect(profiles[name].credentialsSource, name).not.toBe("local");
    }
  });
});

interface BuildJob {
  name: string;
  type?: string;
  platform?: string;
  profile?: string;
}

interface Workflow {
  triggers: string[];
  jobs: BuildJob[];
}

/**
 * Minimal reader for the YAML subset these workflow files use (no `yaml`
 * dependency is installed). It records the trigger names under a top-level
 * `on:` key and the `type`/`params` of each job under `jobs:`.
 */
function parseWorkflow(text: string): Workflow {
  const triggers: string[] = [];
  const jobs: BuildJob[] = [];
  let inOn = false;
  let inJobs = false;
  let current: BuildJob | null = null;
  let inParams = false;

  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\t/g, "  ");
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const indent = line.length - line.trimStart().length;

    if (indent === 0) {
      inOn = false;
      inJobs = false;
      current = null;
      inParams = false;

      const on = /^on:\s*(.*)$/.exec(trimmed);
      if (on !== null) {
        inOn = true;
        const inline = on[1].trim();
        if (inline !== "") {
          triggers.push(
            ...inline
              .replace(/^\[/, "")
              .replace(/\]$/, "")
              .split(",")
              .map((entry) => entry.trim())
              .filter((entry) => entry !== ""),
          );
        }
      }
      if (/^jobs:\s*$/.test(trimmed)) inJobs = true;
      continue;
    }

    if (inOn) {
      triggers.push(trimmed.replace(/:\s*$/, ""));
      continue;
    }
    if (!inJobs) continue;

    const job = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line);
    if (job !== null) {
      current = { name: job[1] };
      jobs.push(current);
      inParams = false;
      continue;
    }
    if (current === null) continue;

    if (/^ {4}params:\s*$/.test(line)) {
      inParams = true;
      continue;
    }
    if (/^ {4}\S/.test(line)) {
      inParams = false;
    }

    const entry = /^ +([A-Za-z0-9_-]+):\s*(.+?)\s*$/.exec(line);
    if (entry === null) continue;
    const [, key, value] = entry;
    if (inParams) {
      if (key === "platform") current.platform = value;
      if (key === "profile") current.profile = value;
    } else if (key === "type") {
      current.type = value;
    }
  }

  return { triggers, jobs };
}

function readWorkflows(): { file: string; workflow: Workflow }[] {
  const files = readdirSync(workflowsDir).filter(
    (file) => file.endsWith(".yml") || file.endsWith(".yaml"),
  );
  expect(files.length, "no .eas/workflows/*.yml files found").toBeGreaterThan(
    0,
  );
  return files.map((file) => ({
    file,
    workflow: parseWorkflow(readFileSync(join(workflowsDir, file), "utf8")),
  }));
}

/**
 * True when the YAML text has a top-level `on` key in any form: plain,
 * quoted, block or flow mapping. The policy is no `on` key at all, so this
 * does not need to parse the triggers (review of PR #39).
 */
function hasTopLevelOn(text: string): boolean {
  const doc: unknown = parseYaml(text);
  return doc !== null && typeof doc === "object" && Object.hasOwn(doc, "on");
}

describe("development client builds", () => {
  it("have expo-dev-client installed when any profile sets developmentClient", () => {
    const usesDevClient = Object.keys(profiles).filter(
      (name) => resolveProfile(name).developmentClient === true,
    );
    const appPackage = JSON.parse(
      readFileSync(join(repoRoot, "apps", "app", "package.json"), "utf8"),
    ) as { dependencies?: Record<string, string> };
    if (usesDevClient.length > 0) {
      expect(
        appPackage.dependencies?.["expo-dev-client"],
        `${usesDevClient.join(", ")} set developmentClient; EAS needs expo-dev-client`,
      ).toBeDefined();
    }
  });
});

describe("hasTopLevelOn", () => {
  it.each([
    ["plain block", "on:\n  push:\n"],
    ["flow mapping", "on: {push: {branches: [main]}}\n"],
    ["double-quoted key", '"on":\n  schedule:\n'],
    ["single-quoted key", "'on': [push]\n"],
    ["explicit key", "? on\n: {push: {}}\n"],
    ["tagged key", "!!str on: {push: {}}\n"],
  ])("detects %s", (_label, text) => {
    expect(hasTopLevelOn(`name: x\n${text}jobs: {}\n`)).toBe(true);
  });

  it("ignores comments and nested keys", () => {
    expect(hasTopLevelOn("# on: push\nname: x\njobs:\n  a:\n    on: x\n")).toBe(
      false,
    );
  });
});

describe("apps/app/.eas/workflows definitions", () => {
  it("has no top-level on key in any YAML form (manual-only)", () => {
    for (const file of readdirSync(workflowsDir).filter((f) =>
      /\.ya?ml$/.test(f),
    )) {
      const text = readFileSync(join(workflowsDir, file), "utf8");
      expect(hasTopLevelOn(text), `${file} must not have an on key`).toBe(
        false,
      );
    }
  });

  it("stays manual-only (no push, pull_request, pull_request_labeled or schedule)", () => {
    const forbidden = [
      "push",
      "pull_request",
      "pull_request_labeled",
      "schedule",
    ];
    for (const { file, workflow } of readWorkflows()) {
      for (const trigger of forbidden) {
        expect(
          workflow.triggers,
          `${file} must not trigger on ${trigger}`,
        ).not.toContain(trigger);
      }
    }
  });

  it("only names build profiles that eas.json defines", () => {
    for (const { file, workflow } of readWorkflows()) {
      const buildJobs = workflow.jobs.filter((job) => job.type === "build");
      expect(buildJobs.length, `${file} has no build job`).toBeGreaterThan(0);
      for (const job of buildJobs) {
        expect(job.profile, `${file} ${job.name} params.profile`).toBeDefined();
        expect(
          Object.keys(profiles),
          `${file} ${job.name} profile ${job.profile}`,
        ).toContain(job.profile);
      }
    }
  });

  it("only builds android or ios", () => {
    for (const { file, workflow } of readWorkflows()) {
      for (const job of workflow.jobs.filter((j) => j.type === "build")) {
        expect(["android", "ios"], `${file} ${job.name} platform`).toContain(
          job.platform,
        );
      }
    }
  });
});
