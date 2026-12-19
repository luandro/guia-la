import { readFileSync } from "node:fs";

import { expect, it } from "vitest";
import { parse } from "yaml";

interface Step {
  run?: string;
}

const read = (path: string) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

// 06-4b: app.config.ts imports the git-ignored app.config.generated.js, so
// every native build path must run compose before Expo reads the config.
const COMPOSE = "pnpm compose --profile flagship";

it("composes the flagship widgets before eas-cli reads app.config.ts", () => {
  const workflow = parse(read(".github/workflows/native-builds.yml")) as {
    jobs: Record<string, { steps?: Step[] }>;
  };
  const steps =
    Object.values(workflow.jobs).find((job) =>
      (job.steps ?? []).some((step) => (step.run ?? "").includes("eas-cli")),
    )?.steps ?? [];
  const composeAt = steps.findIndex((step) => step.run === COMPOSE);
  const buildAt = steps.findIndex((step) =>
    (step.run ?? "").includes("eas-cli"),
  );
  expect(buildAt, "EAS build step").toBeGreaterThan(-1);
  expect(composeAt, "compose step").toBeGreaterThan(-1);
  expect(buildAt).toBeGreaterThan(composeAt);
});

it("composes the flagship widgets on the EAS worker after install", () => {
  const app = JSON.parse(read("apps/app/package.json")) as {
    scripts?: Record<string, string>;
  };
  expect(app.scripts?.["eas-build-post-install"]).toBe(
    "pnpm --dir ../.. compose --profile flagship",
  );
});

it("builds only the flagship variant natively, so composing flagship is right", () => {
  const eas = JSON.parse(read("apps/app/eas.json")) as {
    build: Record<string, { env?: Record<string, string> }>;
  };
  for (const [name, profile] of Object.entries(eas.build)) {
    if (profile.env?.APP_VARIANT !== undefined) {
      expect(profile.env.APP_VARIANT, name).toBe("flagship");
    }
  }
});
