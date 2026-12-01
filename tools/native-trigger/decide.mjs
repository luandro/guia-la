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
//        label names), BEFORE_SHA, AFTER_SHA, PR_BASE_SHA, PR_HEAD_SHA,
//        HEAD_REPO, BASE_REPO, GITHUB_OUTPUT (optional)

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
  // Icons and splash images referenced by app.config.ts are baked in at
  // build time, so a change to them changes the native artifact.
  "apps/app/assets/**",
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

/**
 * Decide whether this event should start a native build.
 *
 * @param {object} input
 * @param {string} input.eventName      github.event_name
 * @param {string} [input.action]       github.event.action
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
  // pull request. Not applied to reopened: no labeled event fires on reopen.
  if (action === "opened" && labels.includes("native")) {
    return {
      build: false,
      reason:
        'opened with the "native" label: the labeled event builds it, so this avoids a second build',
    };
  }

  if (NATIVE_TRIGGER_ACTIONS.includes(action)) {
    // Only synchronize can report an unknown range: the commit the push
    // started from is gone and origin cannot supply it.
    if (changedFiles === null) {
      return {
        build: false,
        reason:
          "push range unavailable (history rewritten): apply the native label to build",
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
  const result = decide({
    eventName: env.EVENT_NAME ?? "",
    action: env.EVENT_ACTION ?? "",
    labelName: env.LABEL_NAME ?? "",
    labels: parseLabels(env.PR_LABELS),
    changedFiles: eventChangedFiles(env),
    headRepo: env.HEAD_REPO ?? "",
    baseRepo: env.BASE_REPO ?? "",
  });

  const lines = `build=${result.build}\nreason=${result.reason}\n`;
  if (env.GITHUB_OUTPUT) {
    appendFileSync(env.GITHUB_OUTPUT, lines);
  }
  process.stdout.write(lines);
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(entry).href) {
  main();
}
