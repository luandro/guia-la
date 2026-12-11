import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Failure classes: (1) a local run reuses a stale server on the E2E port and
 * tests an old export; (2) a backend-down or hanging-load test blocks the
 * app's own JavaScript and then claims to prove hydrated behaviour.
 */

const root = join(import.meta.dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("E2E config and specs", () => {
  it("never reuses an existing server on the E2E port", () => {
    expect(read("playwright.e2e.config.ts")).toMatch(
      /reuseExistingServer:\s*false/,
    );
  });

  it("has a hydrated test that lets the JavaScript load", () => {
    const spec = read("apps/app/e2e/backend-down.spec.ts");
    expect(spec).toMatch(/test\("hydrated:/);
  });

  it("does not claim the hydrated test detects an uncleared timer", () => {
    const spec = read("apps/app/e2e/backend-down.spec.ts");
    const plan = read("docs/features/phase-05-tests/plan.md");
    for (const text of [spec, plan]) {
      expect(text).not.toMatch(/timer that is not\s+(?:\/\/\s*)?cleared/);
      expect(text).toMatch(/use-destination\.test\.ts/);
    }
  });

  it("titles the asset-blocked tests as server-rendered, not as the deadline", () => {
    const spec = read("apps/app/e2e/backend-down.spec.ts");
    expect(spec).toMatch(/server-rendered list without JS assets/);
    expect(spec).not.toMatch(
      /hanging load: no unbounded spinner within the 8 s/,
    );
  });
});
