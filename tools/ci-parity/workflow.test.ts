import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";
import { parse } from "yaml";

it("runs the Worker HTTP smoke immediately after D1 parity under the same gate", () => {
  const workflow = parse(
    readFileSync(
      join(import.meta.dirname, "../../.github/workflows/ci.yml"),
      "utf8",
    ),
  ) as {
    jobs: {
      workspace: { steps: { name?: string; if?: string; run?: string }[] };
    };
  };
  const steps = workflow.jobs.workspace.steps;
  const parity = steps.findIndex(
    (step) => step.name === "D1 parity on workerd",
  );
  expect(parity).toBeGreaterThanOrEqual(0);
  expect(steps[parity + 1]).toMatchObject({
    name: "Worker HTTP smoke on workerd",
    if: "steps.changed.outputs.parity == 'true'",
    run: "pnpm test:workerd",
  });
});
