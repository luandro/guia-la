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

const workspaceSteps = workflow.jobs.workspace.steps as (Step & {
  id?: string;
})[];

it("provisions version-keyed Chromium in the Fast gate workspace job before browser tests", () => {
  expect(workflow.jobs.gate).toHaveProperty(
    "needs",
    expect.arrayContaining(["workspace"]),
  );
  const version = workspaceSteps.findIndex((step) => step.id === "playwright");
  expect(
    version,
    "missing workspace Playwright version resolution",
  ).toBeGreaterThanOrEqual(0);
  expect(workspaceSteps[version].run).toContain(
    "pnpm exec playwright --version",
  );
  expect(workspaceSteps[version].run).toContain("$GITHUB_OUTPUT");

  const cache = workspaceSteps.findIndex(
    (step) =>
      step.uses?.startsWith("actions/cache@") &&
      step.with?.path === "~/.cache/ms-playwright",
  );
  expect(
    cache,
    "missing browser cache after version resolution",
  ).toBeGreaterThan(version);
  expect(workspaceSteps[cache].with?.key).toBe(
    "playwright-${{ runner.os }}-${{ steps.playwright.outputs.version }}",
  );

  const install = workspaceSteps.findIndex((step) =>
    runLines(step).includes(
      "pnpm exec playwright install --with-deps chromium",
    ),
  );
  expect(
    install,
    "missing Chromium install after browser cache",
  ).toBeGreaterThan(cache);
  expect(
    workspaceSteps
      .slice(0, install)
      .flatMap(runLines)
      .filter((line) => /\b(?:pnpm e2e|playwright test)\b/.test(line)),
  ).toEqual([]);
});

it.each(profiles.slice(0, 2))(
  "runs the excluded-route Playwright spec against the %s scratch export",
  (profile) => {
    const dist = `$RUNNER_TEMP/widgets-${profile}/export`;
    const assertion = workspaceSteps.findIndex((step) =>
      step.run?.includes(
        `tools/assert-exclusion.mjs --profile ${profile} --dist "${dist}"`,
      ),
    );
    expect(
      assertion,
      `missing scratch assertion for ${profile}`,
    ).toBeGreaterThanOrEqual(0);
    const browser = workspaceSteps.findIndex((step) =>
      runLines(step).includes(
        `PLAYWRIGHT_WIDGET_EXPORT_ROOT="${dist}" PLAYWRIGHT_WIDGET_PROFILE=${profile} PLAYWRIGHT_NOT_FOUND_FALLBACK=1 pnpm e2e widget-excluded-route.spec.ts`,
      ),
    );
    expect(
      browser,
      `missing dedicated excluded-route Playwright step for ${profile}`,
    ).toBeGreaterThan(assertion);
    const nextProfile = profiles[profiles.indexOf(profile) + 1];
    const nextCompose = workspaceSteps.findIndex((step) =>
      runLines(step).includes(`pnpm compose --profile ${nextProfile}`),
    );
    expect(browser).toBeLessThan(nextCompose);
  },
);

it("runs the flagship switcher smoke against the flagship scratch export", () => {
  const dist = "$RUNNER_TEMP/widgets-flagship/export";
  const assertion = workspaceSteps.findIndex((step) =>
    step.run?.includes(
      `tools/assert-exclusion.mjs --profile flagship --dist "${dist}"`,
    ),
  );
  expect(
    assertion,
    "missing flagship scratch assertion",
  ).toBeGreaterThanOrEqual(0);
  const browser = workspaceSteps.findIndex((step) =>
    runLines(step).includes(
      `PLAYWRIGHT_FLAGSHIP_EXPORT_ROOT="${dist}" pnpm e2e destination-switcher.spec.ts`,
    ),
  );
  expect(
    browser,
    "missing dedicated flagship switcher Playwright step",
  ).toBeGreaterThan(assertion);
});
