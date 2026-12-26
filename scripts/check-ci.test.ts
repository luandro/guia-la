import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

import {
  driftProblems,
  parseArgs,
  probe,
  resolveSelection,
  runSteps,
  stepEnv,
  summarize,
} from "./check-ci.mjs";
import {
  CI_ONLY_JOBS,
  CI_ONLY_WORKFLOWS,
  NOT_GATES,
  STEPS,
} from "./check-ci-steps.mjs";

/**
 * Issue #147: `pnpm check:ci` mirrors ci.yml locally.
 *
 * Failure classes: (1) ci.yml gains a gate (a step, a job or a workflow) that
 * the local command neither runs nor lists as CI-only, so a local pass stops
 * meaning a CI pass; (2) a mapping names a CI step that no longer exists;
 * (3) a step with a missing prerequisite reads as passed instead of skipped;
 * (4) a failure is swallowed or stops the run before the rest is reported;
 * (5) the command can rewrite visual baselines; (6) a CI command changes
 * under the same step name; (7) an inherited CHECK_DOCS_ONLY or an --only
 * selection turns a gate into a silent skip.
 */

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const workflows = join(root, ".github", "workflows");
type Job = { steps?: { name?: string; run?: string }[] };
const ci = parseYaml(readFileSync(join(workflows, "ci.yml"), "utf8")) as {
  jobs: Record<string, Job>;
};

const mirrored = new Map<string, Set<string>>();
for (const step of STEPS)
  for (const [job, names] of Object.entries(step.ci)) {
    const set = mirrored.get(job) ?? new Set<string>();
    for (const n of names) set.add(n);
    mirrored.set(job, set);
  }

describe("check:ci mirrors ci.yml", () => {
  it("accounts for every ci.yml job", () => {
    for (const job of Object.keys(ci.jobs))
      expect(
        mirrored.has(job) || job in CI_ONLY_JOBS,
        `ci.yml job "${job}" is neither mirrored nor CI-only`,
      ).toBe(true);
  });

  it("runs or explains every run step of the mirrored jobs", () => {
    for (const job of mirrored.keys()) {
      for (const step of ci.jobs[job]?.steps ?? []) {
        if (!step.run) continue;
        const name = step.name ?? "";
        expect(
          mirrored.get(job)!.has(name) || name in NOT_GATES,
          `ci.yml ${job} step "${name}" is not mirrored by check:ci`,
        ).toBe(true);
      }
    }
  });

  it("runs the same commands as every mirrored CI step", () => {
    expect(driftProblems(ci)).toEqual([]);
  });

  it("notices a CI command that changed under the same step name", () => {
    const changed = structuredClone(ci);
    const step = changed.jobs.e2e.steps!.find(
      (x) => x.name === "E2E journeys",
    )!;
    step.run = "pnpm e2e --shard 1/2";
    expect(driftProblems(changed)).toEqual([
      'e2e does not run ci.yml e2e "E2E journeys": pnpm e2e --shard 1/2',
    ]);
    const prefix = structuredClone(ci);
    prefix.jobs.workspace.steps!.find(
      (x) => x.name === "D1 parity on workerd",
    )!.run = "pnpm test";
    expect(driftProblems(prefix)).toEqual([
      'parity does not run ci.yml workspace "D1 parity on workerd": pnpm test',
    ]);
    const renamed = structuredClone(ci);
    renamed.jobs.e2e.steps!.find((x) => x.name === "E2E journeys")!.name =
      "Journeys";
    expect(driftProblems(renamed)).toEqual([
      'ci.yml has no e2e step "E2E journeys" (e2e)',
    ]);
  });

  it("accounts for every workflow file", () => {
    for (const file of readdirSync(workflows).filter((f) => /\.ya?ml$/.test(f)))
      expect(
        file === "ci.yml" || file in CI_ONLY_WORKFLOWS,
        `workflow ${file} is neither ci.yml nor listed as CI-only`,
      ).toBe(true);
  });

  it("never updates visual baselines", () => {
    const all = STEPS.flatMap((s) => s.commands("/scratch")).join("\n");
    expect(all).not.toMatch(/visual:update|--update|update-snapshots=all/);
  });
});

describe("check:ci runner", () => {
  const step = (id: string, extra = {}) => ({
    id,
    title: id,
    needs: [] as string[],
    ci: {},
    commands: () => [`run ${id}`],
    ...extra,
  });

  function go(steps: ReturnType<typeof step>[], fail: string[] = [], has = {}) {
    const ran: string[] = [];
    const results = runSteps(steps, {
      has: { deps: true, chromium: true, docker: true, network: true, ...has },
      scratch: "/scratch",
      log: () => {},
      exec: (cmd: string) => {
        ran.push(cmd);
        return fail.some((f) => cmd === `run ${f}`) ? 1 : 0;
      },
    });
    return { ran, results };
  }

  it("skips a step with a missing prerequisite and says why", () => {
    const { ran, results } = go([step("e2e", { needs: ["chromium"] })], [], {
      chromium: false,
    });
    expect(ran).toEqual([]);
    expect(results[0]).toMatchObject({ status: "SKIP" });
    expect(results[0].reason).toMatch(/playwright install/);
  });

  it("keeps going after a failure and reports it", () => {
    const { ran, results } = go([step("a"), step("b")], ["a"]);
    expect(ran).toEqual(["run a", "run b"]);
    expect(results.map((r) => r.status)).toEqual(["FAIL", "PASS"]);
    expect(summarize(results).code).toBe(1);
    expect(summarize(results).lines.at(-1)).toBe("check:ci: FAILED (a)");
  });

  it("skips a step whose required earlier step failed", () => {
    const { results } = go([step("a"), step("b", { after: "a" })], ["a"]);
    expect(results[1]).toMatchObject({
      status: "SKIP",
      reason: "needs step a to pass first",
    });
  });

  it("ends OK only when nothing was skipped", () => {
    const all = go([step("a")]).results;
    expect(summarize(all).lines.at(-1)).toBe("check:ci: OK");
    const some = go([step("a"), step("v", { needs: ["docker"] })], [], {
      docker: false,
    }).results;
    const s = summarize(some);
    expect(s.lines.at(-1)).toBe("check:ci: OK with skipped steps (v)");
    expect(s.code).toBe(0);
    expect(summarize(some, { strict: true }).code).toBe(1);
  });

  it("runs the docs checks on a fresh clone and skips only the workspace", () => {
    const fresh = { deps: false, chromium: false, docker: false };
    const { results } = go(
      STEPS.filter((s) => s.id === "docs" || s.id === "workspace") as never,
      [],
      fresh,
    );
    expect(results.map((r) => [r.id, r.status])).toEqual([
      ["docs", "PASS"],
      ["workspace", "SKIP"],
    ]);
  });

  it("drops inherited variables that narrow or redirect a gate", () => {
    const env = stepEnv({
      CHECK_DOCS_ONLY: "1",
      PLAYWRIGHT_FLAGSHIP_EXPORT_ROOT: "/elsewhere",
      PLAYWRIGHT_WIDGET_EXPORT_ROOT: "/elsewhere",
      PLAYWRIGHT_WIDGET_PROFILE: "flagship",
      PLAYWRIGHT_NOT_FOUND_FALLBACK: "1",
      PLAYWRIGHT_LOCAL_API: "1",
      PATH: "/bin",
    });
    expect(env).toEqual({ CI: "1", PATH: "/bin" });
  });

  it("lets the a11y steps use the documented Chromium override", () => {
    const has = probe(root, {
      PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: process.execPath,
    });
    expect(has.a11yChromium).toBe(true);
    for (const id of ["a11y-storybook", "a11y-app"])
      expect(STEPS.find((s) => s.id === id)!.needs).toContain("a11yChromium");
    expect(STEPS.find((s) => s.id === "e2e")!.needs).toContain("chromium");
  });

  it("pulls in the earlier step that a selected step needs", () => {
    const ids = (argv: string[]) =>
      resolveSelection(parseArgs(argv)).map((s: { id: string }) => s.id);
    expect(ids(["--only", "credentials"])).toEqual(["s1", "credentials"]);
    expect(ids(["--only", "widgets-flagship-browser"])).toEqual([
      "widgets-flagship",
      "widgets-flagship-browser",
    ]);
    expect(() =>
      resolveSelection(parseArgs(["--only", "credentials", "--skip", "s1"])),
    ).toThrow(/needs step "s1"/);
    expect(() => resolveSelection(parseArgs(["--skip", "s1"]))).toThrow(
      /needs step "s1"/,
    );
    expect(ids(["--skip", "s1,credentials"])).not.toContain("credentials");
  });

  it("rejects unknown steps and arguments", () => {
    expect(() => parseArgs(["--only", "nope"])).toThrow(/unknown step/);
    expect(() => parseArgs(["--fast"])).toThrow(/unknown argument/);
    expect(() => parseArgs(["--only", ","])).toThrow(/needs a comma-separated/);
    expect(parseArgs(["--skip", "deps,audit"]).skip).toEqual(
      new Set(["deps", "audit"]),
    );
  });
});
