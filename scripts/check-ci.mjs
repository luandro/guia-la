#!/usr/bin/env node
// pnpm check:ci — run locally what .github/workflows/ci.yml checks (issue #147).
//
//   pnpm check:ci                 every mirrored step whose prerequisites exist
//   pnpm check:ci --list          the steps, their prerequisites and CI-only checks
//   pnpm check:ci --only e2e,s1   just these (plus any earlier step they need)
//   pnpm check:ci --skip deps     all but these steps
//   pnpm check:ci --strict        a skipped step fails the run too
//
// Every step runs even after another fails, so one run reports everything.
// A step whose prerequisite is missing (Chromium, Docker, node_modules) is
// reported as SKIPPED with the reason, never as passed. Exit code: 1 if any
// step failed (or, with --strict, was skipped), 0 otherwise. The last line is
// "check:ci: OK" only when every selected step ran and passed.
//
// Nothing here installs browsers or updates baselines: visual runs compare-only
// and the commands run with CI=1, as on GitHub, so Vitest does not write new
// snapshots. An inherited CHECK_DOCS_ONLY is dropped, so the workspace step
// cannot pass without running pnpm check. Native builds and credential-dependent deploys stay CI-only.

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  CI_ONLY_JOBS,
  CI_ONLY_WORKFLOWS,
  NOT_GATES,
  STEPS,
} from "./check-ci-steps.mjs";

const HINTS = {
  deps: "node_modules missing: run `pnpm install --frozen-lockfile`",
  chromium:
    "Playwright Chromium not installed: run `pnpm exec playwright install --with-deps chromium`",
  a11yChromium:
    "no Chromium: run `pnpm exec playwright install --with-deps chromium` or set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH",
  docker:
    "no running Docker daemon (visual runs in the pinned Playwright image)",
};

/** Probes the machine for each prerequisite; "network" is tried, not probed. */
export function probe(root, env = process.env) {
  const has = { network: true };
  has.deps = existsSync(join(root, "node_modules"));
  has.chromium = false;
  try {
    const require = createRequire(join(root, "package.json"));
    const path = require("playwright").chromium.executablePath();
    has.chromium = Boolean(path) && existsSync(path);
  } catch {
    has.chromium = false;
  }
  // The a11y tools also accept a Chromium binary through this variable
  // (docs/quality/a11y.md); the E2E config does not, so only they use it.
  const override = env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  has.a11yChromium = has.chromium || Boolean(override && existsSync(override));
  has.docker = spawnSync("docker", ["info"], { stdio: "ignore" }).status === 0;
  return has;
}

/** Parses argv into { list, strict, only, skip }; throws on unknown input. */
export function parseArgs(argv, steps = STEPS) {
  const ids = new Set(steps.map((s) => s.id));
  const out = { list: false, strict: false, only: null, skip: new Set() };
  const take = (i, flag) => {
    const value = argv[i + 1];
    if (!value)
      throw new Error(`${flag} needs a comma-separated list of steps`);
    const picked = value.split(",").filter(Boolean);
    if (!picked.length)
      throw new Error(`${flag} needs a comma-separated list of steps`);
    for (const id of picked)
      if (!ids.has(id)) throw new Error(`unknown step "${id}" (see --list)`);
    return picked;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--list") out.list = true;
    else if (arg === "--strict") out.strict = true;
    else if (arg === "--only") out.only = new Set(take(i++, arg));
    else if (arg === "--skip")
      for (const id of take(i++, arg)) out.skip.add(id);
    else throw new Error(`unknown argument "${arg}"`);
  }
  return out;
}

/**
 * The steps to run for parsed args, in CI order. --only also pulls in the
 * earlier steps a selected step needs (a browser smoke needs its export);
 * skipping such a step while its dependent runs is an error, because the
 * dependent could then only be skipped.
 */
export function resolveSelection(args, steps = STEPS) {
  const byId = new Map(steps.map((s) => [s.id, s]));
  let chosen = new Set(steps.map((s) => s.id));
  if (args.only) {
    chosen = new Set();
    const add = (id) => {
      if (chosen.has(id)) return;
      chosen.add(id);
      const after = byId.get(id)?.after;
      if (after) add(after);
    };
    for (const id of args.only) add(id);
  }
  for (const id of args.skip) chosen.delete(id);
  for (const id of chosen) {
    const after = byId.get(id)?.after;
    if (after && !chosen.has(after))
      throw new Error(`step "${id}" needs step "${after}"; do not skip it`);
  }
  return steps.filter((s) => chosen.has(s.id));
}

/**
 * Variables that narrow or redirect a gate when inherited: a docs-only
 * check.sh, or E2E pointed at another export or at one of its parts. The
 * steps that need them set them in their own command.
 */
const DROPPED_ENV = [
  "CHECK_DOCS_ONLY",
  "PLAYWRIGHT_FLAGSHIP_EXPORT_ROOT",
  "PLAYWRIGHT_WIDGET_EXPORT_ROOT",
  "PLAYWRIGHT_WIDGET_PROFILE",
  "PLAYWRIGHT_NOT_FOUND_FALLBACK",
  "PLAYWRIGHT_LOCAL_API",
];

/** The environment for every step: CI=1 as on GitHub, no inherited narrowing. */
export function stepEnv(base = process.env) {
  const env = { ...base, CI: "1" };
  for (const name of DROPPED_ENV) delete env[name];
  return env;
}

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const norm = (text) => text.replace(/\s+/g, " ").trim();

/**
 * Differences between ci.yml and the local steps: for every mirrored CI step,
 * each line of its run command (with $RUNNER_TEMP read as the scratch dir)
 * must appear in the local step's commands. Returns readable problems.
 */
export function driftProblems(ciDoc, steps = STEPS) {
  const problems = [];
  for (const step of steps) {
    // Commands are joined with ";" so each one ends at a command boundary.
    const local = ` ${norm(step.commands("/scratch").join(" ; "))} `;
    for (const [job, names] of Object.entries(step.ci)) {
      for (const name of names) {
        const ciStep = (ciDoc.jobs?.[job]?.steps ?? []).find(
          (x) => x.name === name,
        );
        if (!ciStep) {
          problems.push(`ci.yml has no ${job} step "${name}" (${step.id})`);
          continue;
        }
        for (const line of String(ciStep.run ?? "").split("\n")) {
          const want = norm(line.replaceAll("$RUNNER_TEMP", "/scratch"));
          // Whole commands only: "pnpm test" must not match "pnpm test:parity".
          const whole = new RegExp(
            `(?:^|[\\s;&|({])${escapeRe(want)}(?=\\s*(?:&&|\\|\\||;|\\||>|\\)|}|$))`,
          );
          if (want && !whole.test(local))
            problems.push(
              `${step.id} does not run ci.yml ${job} "${name}": ${want}`,
            );
        }
      }
    }
  }
  return problems;
}

/**
 * Runs the selected steps in order and returns one result per step:
 * { id, status: "PASS" | "FAIL" | "SKIP", reason }.
 */
export function runSteps(steps, { has, exec, scratch, log = console.log }) {
  const results = [];
  const passed = new Set();
  for (const step of steps) {
    const missing = step.needs.find((n) => !has[n]);
    if (missing) {
      results.push({ id: step.id, status: "SKIP", reason: HINTS[missing] });
      continue;
    }
    if (step.after && !passed.has(step.after)) {
      results.push({
        id: step.id,
        status: "SKIP",
        reason: `needs step ${step.after} to pass first`,
      });
      continue;
    }
    log(`\n▶ ${step.id}: ${step.title}`);
    let failed = null;
    for (const command of step.commands(scratch)) {
      log(`$ ${command}`);
      const code = exec(command);
      if (code !== 0) {
        failed = `exit ${code}: ${command}`;
        break;
      }
    }
    if (failed) results.push({ id: step.id, status: "FAIL", reason: failed });
    else {
      passed.add(step.id);
      results.push({ id: step.id, status: "PASS", reason: "" });
    }
  }
  return results;
}

/** The summary lines and exit code for a set of results. */
export function summarize(results, { strict = false } = {}) {
  const lines = ["", "check:ci summary"];
  for (const r of results)
    lines.push(
      `  ${r.status.padEnd(4)}  ${r.id}${r.reason ? ` (${r.reason})` : ""}`,
    );
  const failed = results.filter((r) => r.status === "FAIL");
  const skipped = results.filter((r) => r.status === "SKIP");
  let code = 0;
  if (failed.length) {
    lines.push(`check:ci: FAILED (${failed.map((r) => r.id).join(", ")})`);
    code = 1;
  } else if (skipped.length) {
    lines.push(
      `check:ci: OK with skipped steps (${skipped.map((r) => r.id).join(", ")})`,
    );
    if (strict) code = 1;
  } else {
    lines.push("check:ci: OK");
  }
  return { lines, code };
}

function listing(has) {
  const lines = ["Mirrored CI steps (run in this order):"];
  for (const s of STEPS) {
    const missing = s.needs.filter((n) => has && !has[n]);
    const state = missing.length ? `  [would skip: ${missing.join(", ")}]` : "";
    lines.push(
      `  ${s.id.padEnd(30)} ${s.title}  needs: ${s.needs.join(", ")}${state}`,
    );
  }
  lines.push("", "CI setup and report steps (not gates):");
  for (const [name, why] of Object.entries(NOT_GATES))
    lines.push(`  ${name}: ${why}`);
  lines.push("", "CI-only jobs in ci.yml:");
  for (const [job, why] of Object.entries(CI_ONLY_JOBS))
    lines.push(`  ${job}: ${why}`);
  lines.push("", "CI-only workflows (native builds, credentials):");
  for (const [file, why] of Object.entries(CI_ONLY_WORKFLOWS))
    lines.push(`  ${file}: ${why}`);
  return lines.join("\n");
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`check:ci: ${err.message}`);
    process.exit(2);
  }
  const has = probe(root);
  if (args.list) {
    console.log(listing(has));
    return;
  }
  let steps;
  try {
    steps = resolveSelection(args);
  } catch (err) {
    console.error(`check:ci: ${err.message}`);
    process.exit(2);
  }
  const scratch = mkdtempSync(join(tmpdir(), "guia-la-check-ci-"));
  const results = runSteps(steps, {
    has,
    scratch,
    exec: (command) =>
      spawnSync("bash", ["-c", command], {
        cwd: root,
        stdio: "inherit",
        env: stepEnv(),
      }).status ?? 1,
  });
  const { lines, code } = summarize(results, { strict: args.strict });
  // The verdict stays the last line, as AGENTS.md documents.
  console.log(`\n(scratch exports and logs: ${scratch})`);
  console.log(lines.join("\n"));
  process.exit(code);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main();
