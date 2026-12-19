import { readFileSync } from "node:fs";

import { expect, it } from "vitest";
import { parse } from "yaml";

interface Step {
  run?: string;
  uses?: string;
  if?: string;
  with?: Record<string, unknown>;
}

const workflow = parse(
  readFileSync(
    new URL("../../.github/workflows/ci.yml", import.meta.url),
    "utf8",
  ),
) as { jobs: Record<string, { steps: Step[] }> };

const profiles = ["cotijuba-web", "serra-web", "flagship"] as const;

function runLines(step: Step): string[] {
  return (step.run ?? "")
    .split("\n")
    .flatMap((line) => line.split(" && "))
    .map((line) => line.trim());
}

it("runs the widget exclusion gates in profile order after the default export checks", () => {
  const steps = workflow.jobs.workspace.steps;
  const check = steps.findIndex((step) => step.run === "pnpm check");
  const s1 = steps.findIndex(
    (step) => step.run === "pnpm s1 && pnpm bundle:scan",
  );
  const credentials = steps.findIndex(
    (step) => step.run === "pnpm credentials:check",
  );
  expect(check, "workspace check").toBeGreaterThanOrEqual(0);
  expect(s1, "unchanged S1 export and bundle scan").toBeGreaterThan(check);
  expect(credentials, "unchanged credentials scan").toBeGreaterThan(s1);

  const composeSteps = steps.flatMap((step) =>
    runLines(step).filter((line) => /^pnpm compose(?:\s|:check\b)/.test(line)),
  );

  let previous = credentials;
  function next(label: string, matches: (step: Step) => boolean): Step {
    const index = steps.findIndex(
      (step, index) => index > previous && matches(step),
    );
    expect(index, label).toBeGreaterThan(previous);
    previous = index;
    return steps[index];
  }

  for (const profile of profiles) {
    const scratch = `$RUNNER_TEMP/widgets-${profile}`;
    const dist = `${scratch}/export`;
    const report = `${scratch}/exclusion.md`;
    const log = `${scratch}/export.log`;
    const manifest = `apps/app/src/generated/manifest.${profile}.json`;

    next(
      `missing compose step for ${profile} after the preceding gate`,
      (step) => runLines(step).includes(`pnpm compose --profile ${profile}`),
    );
    next(`missing post-compose check for ${profile}`, (step) =>
      runLines(step).includes(`pnpm compose --check --profile ${profile}`),
    );
    const exportStep = next(`missing scratch export for ${profile}`, (step) =>
      runLines(step).some(
        (line) =>
          line.includes(`APP_VARIANT=${profile} `) &&
          line.includes("expo export -p web"),
      ),
    );
    expect(exportStep.run).toContain("-s external");
    expect(exportStep.run).toContain(`--output-dir "${dist}"`);
    expect(exportStep.run).toContain(`"${log}"`);

    const assertion = next(
      `missing exclusion assertion for ${profile}`,
      (step) => step.run?.includes("tools/assert-exclusion.mjs") === true,
    );
    expect(assertion.run).toContain(`--profile ${profile}`);
    expect(assertion.run).toContain(`--dist "${dist}"`);
    expect(assertion.run).toContain(`--report "${report}"`);

    const evidence = next(
      `missing report and manifest upload for ${profile}`,
      (step) =>
        step.uses?.startsWith("actions/upload-artifact@") === true &&
        String(step.with?.path).includes(manifest),
    );
    expect(evidence.if).toMatch(
      /^(?:\$\{\{\s*)?(?:always\(\)|!cancelled\(\))(?:\s*\}\})?$/,
    );
    expect(String(evidence.with?.path)).toContain(
      `widgets-${profile}/exclusion.md`,
    );
    expect(evidence.with?.["if-no-files-found"]).toBe("ignore");

    const logs = next(
      `missing export log upload for ${profile}`,
      (step) =>
        step.uses?.startsWith("actions/upload-artifact@") === true &&
        String(step.with?.path).includes(`widgets-${profile}/export.log`),
    );
    expect(logs.if).toMatch(/^(?:\$\{\{\s*)?failure\(\)(?:\s*\}\})?$/);
    expect(logs.with?.["if-no-files-found"]).toBe("ignore");
  }

  expect(composeSteps).toEqual(
    profiles.flatMap((profile) => [
      `pnpm compose --profile ${profile}`,
      `pnpm compose --check --profile ${profile}`,
    ]),
  );
});
