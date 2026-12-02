#!/usr/bin/env node
// Native EAS build trigger policy (Phase 04, PR 04-7).
//
// D-08 and D-16: the free tier gives 15 Android and 15 iOS builds a month, so
// native builds run ONLY on the `native` pull request label, a native path
// filter, the weekly schedule and a manual dispatch. Never nightly, never on
// every PR push: each trigger spends one Android and one iOS simulator slot.
//
// `decide()` is pure so the policy is testable; the CLI mode reads the values
// GitHub exposes as env vars, computes the event's changed files with
// changedFiles(), appends `build` and `reason` to GITHUB_OUTPUT and prints
// the reason to the step log. The reason never names a secret.
//
// Usage: node tools/native-trigger/decide.mjs
//   env: EVENT_NAME, EVENT_ACTION, LABEL_NAME, PR_LABELS (JSON array of
//        label names), PR_STATE, DISPATCH_PLATFORM, BEFORE_SHA, AFTER_SHA,
//        PR_BASE_SHA, PR_HEAD_SHA, HEAD_REPO, BASE_REPO, GITHUB_OUTPUT
//        (optional)

import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { changedFiles, defaultGit } from "./changed-files.mjs";

/**
 * Files whose change means the native build inputs changed. Plain string
 * matching, no glob library: a trailing "/**" is a directory prefix, a
 * trailing "*" is a prefix, anything else is an exact path. `apps/app/src/**`
 * is deliberately absent: a UI-only change never needs a native build.
 */
export const NATIVE_PATH_PATTERNS = [
  "apps/app/eas.json",
  "apps/app/app.config.ts",
  // app.config.js / app.config.mjs / app.config.cjs
  "apps/app/app.config.*",
  "apps/app/app.json",
  "apps/app/package.json",
  // Bundle inputs: module resolution and the Storybook metro wrapper.
  "apps/app/metro.config.js",
  "apps/app/tsconfig.json",
  // Exactly the assets app.config.ts bakes into the native artifact: the
  // icon, the iOS icon directory, the three Android adaptive icon layers and
  // the splash image. One path per reference, so the web favicon and the
  // unreferenced template images never justify a build. decide.test.ts reads
  // app.config.ts and fails when this list drifts from it.
  "apps/app/assets/images/icon.png",
  "apps/app/assets/expo.icon/**",
  "apps/app/assets/images/android-icon-foreground.png",
  "apps/app/assets/images/android-icon-background.png",
  "apps/app/assets/images/android-icon-monochrome.png",
  "apps/app/assets/images/splash-icon.png",
  "apps/app/.eas/**",
  "apps/app/plugins/**",
  "apps/app/android/**",
  "apps/app/ios/**",
];

// pnpm-lock.yaml is deliberately absent: every tools or Dependabot bump
// would spend two builds. The weekly scheduled build catches lockfile-only
// native changes within a week, and the native label covers urgent ones.

function normalize(file) {
  return file.trim().replace(/^\.\//, "");
}

/** True when `file` (a repo-relative path) matches a native path pattern. */
export function isNativePath(file) {
  const target = normalize(file);
  if (target === "") {
    return false;
  }

  return NATIVE_PATH_PATTERNS.some((pattern) => {
    if (pattern.endsWith("/**")) {
      const dir = pattern.slice(0, -3);
      return target === dir || target.startsWith(`${dir}/`);
    }
    if (pattern.endsWith("*")) {
      return target.startsWith(pattern.slice(0, -1));
    }
    return target === pattern;
  });
}

const NATIVE_TRIGGER_ACTIONS = ["opened", "reopened", "synchronize"];

/** The build job legs: one Android device build, one iOS simulator build. */
export const BUILD_LEGS = [
  { platform: "android", profile: "development" },
  { platform: "ios", profile: "development-simulator" },
];

/**
 * The build job matrix for this event, as GitHub's `{"include": [...]}`
 * shape. A manual dispatch builds only the platform the owner selected;
 * every other event builds both legs. An unrecognised or missing platform
 * falls back to both legs, because an empty matrix would run no build and
 * still report green.
 *
 * @param {string} eventName
 * @param {string} [platform]  the workflow_dispatch platform input
 * @returns {{ include: { platform: string, profile: string }[] }}
 */
export function buildMatrix(eventName, platform = "") {
  const requested = eventName === "workflow_dispatch" ? platform : "all";
  if (requested === "android" || requested === "ios") {
    return {
      include: BUILD_LEGS.filter((leg) => leg.platform === requested),
    };
  }
  return { include: [...BUILD_LEGS] };
}

/**
 * Decide whether this event should start a native build.
 *
 * @param {object} input
 * @param {string} input.eventName      github.event_name
 * @param {string} [input.action]       github.event.action
 * @param {string} [input.state]        github.event.pull_request.state
 * @param {string} [input.labelName]    github.event.label.name
 * @param {string[]} [input.labels]     current PR label names
 * @param {string[] | null} [input.changedFiles] files this event changed;
 *        null when the push range is unavailable (rewritten history)
 * @param {string} [input.headRepo]     github.event.pull_request.head.repo.full_name
 * @param {string} [input.baseRepo]     github.event.pull_request.base.repo.full_name
 * @returns {{ build: boolean, reason: string }}
 */
export function decide(input) {
  const {
    eventName = "",
    action = "",
    state = "",
    labelName = "",
    labels = [],
    changedFiles = [],
    headRepo = "",
    baseRepo = "",
  } = input ?? {};

  if (eventName === "schedule") {
    return {
      build: true,
      reason: "weekly schedule: one Android and one iOS simulator build",
    };
  }

  if (eventName === "workflow_dispatch") {
    return {
      build: true,
      reason: "manual dispatch: the owner asked for these builds",
    };
  }

  if (eventName !== "pull_request") {
    return {
      build: false,
      reason: `event ${eventName || "(none)"} is not a native trigger`,
    };
  }

  // A label can be applied to a closed pull request, and the workflow
  // listens to labeled. Without this check that would spend a build on a
  // pull request nobody can merge.
  if (state === "closed") {
    return {
      build: false,
      reason: "pull request is closed: no native build",
    };
  }

  if (headRepo !== baseRepo) {
    return {
      build: false,
      reason: `pull request comes from a fork (${headRepo || "unknown"} != ${baseRepo || "unknown"}): secrets are unavailable`,
    };
  }

  if (action === "labeled") {
    if (labelName === "native") {
      return {
        build: true,
        reason: 'the "native" label was applied',
      };
    }
    return {
      build: false,
      reason: `label "${labelName || "(none)"}" is not the native label`,
    };
  }

  // GitHub sends opened and then labeled for a pull request opened with the
  // label already applied, so building here would spend two builds for one
  // pull request. Not applied to reopened: no labeled event fires on reopen,
  // so there the label alone decides and the diff is irrelevant.
  if (action === "reopened" && labels.includes("native")) {
    return {
      build: true,
      reason:
        'the "native" label was applied before the pull request was reopened',
    };
  }

  if (action === "opened" && labels.includes("native")) {
    return {
      build: false,
      reason:
        'opened with the "native" label: the labeled event builds it, so this avoids a second build',
    };
  }

  if (NATIVE_TRIGGER_ACTIONS.includes(action)) {
    // opened and reopened can report an unavailable range too: a failed
    // diff, or a base commit the checkout cannot reach. Building without
    // knowing the files could submit an unrelated commit.
    if (changedFiles === null) {
      return {
        build: false,
        reason:
          "changed files unavailable (history rewritten or the diff failed): apply the native label to build",
      };
    }

    const matched = changedFiles.map(normalize).filter(isNativePath);
    if (matched.length > 0) {
      return {
        build: true,
        reason: `native path changed: ${matched[0]}`,
      };
    }
    return {
      build: false,
      reason: `pull request ${action}: no native path changed`,
    };
  }

  return {
    build: false,
    reason: `pull request action "${action || "(none)"}" is not a native trigger`,
  };
}

function parseLabels(raw) {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    // A malformed PR_LABELS must not fail the job: the policy needs only
    // LABEL_NAME, and the decision still has to reach GITHUB_OUTPUT.
    return [];
  }
}

/** The files this event changed; only a pull request has a range to diff. */
function eventChangedFiles(env) {
  if (env.EVENT_NAME !== "pull_request") {
    return [];
  }
  return changedFiles({
    action: env.EVENT_ACTION ?? "",
    before: env.BEFORE_SHA ?? "",
    after: env.AFTER_SHA ?? "",
    base: env.PR_BASE_SHA ?? "",
    head: env.PR_HEAD_SHA ?? "",
    git: defaultGit,
  });
}

function main() {
  const env = process.env;
  const eventName = env.EVENT_NAME ?? "";
  const result = decide({
    eventName,
    action: env.EVENT_ACTION ?? "",
    state: env.PR_STATE ?? "",
    labelName: env.LABEL_NAME ?? "",
    labels: parseLabels(env.PR_LABELS),
    changedFiles: eventChangedFiles(env),
    headRepo: env.HEAD_REPO ?? "",
    baseRepo: env.BASE_REPO ?? "",
  });

  // One output block: build, reason and the matrix the build job expands
  // with fromJSON. JSON on one line keeps GITHUB_OUTPUT single-line safe.
  const matrix = JSON.stringify(
    buildMatrix(eventName, env.DISPATCH_PLATFORM ?? ""),
  );
  // reason can carry a git path, and with -z a path may contain CR or LF:
  // written raw it could add a record (a second build=) to GITHUB_OUTPUT.
  // JSON-escape it so every value stays on its own single line.
  const reason = JSON.stringify(result.reason).slice(1, -1);
  const lines = `build=${result.build}\nreason=${reason}\nmatrix=${matrix}\n`;
  if (env.GITHUB_OUTPUT) {
    appendFileSync(env.GITHUB_OUTPUT, lines);
  }
  process.stdout.write(lines);
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main();
}
