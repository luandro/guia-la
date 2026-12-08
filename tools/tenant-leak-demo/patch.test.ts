// 07-12: the deliberate-failure demo cannot rot. It runs in the tools
// project (no Worker imports), against the live repository source.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ANCHOR, LEAKED, applyLeak } from "./patch.mjs";
import { trapFired } from "./trap.mjs";

const source = readFileSync(
  join(import.meta.dirname, "../../packages/db/src/repository.ts"),
  "utf8",
);

describe("the tenant-leak demo", () => {
  it("finds its anchor exactly once in the live repository", () => {
    expect(source.split(ANCHOR).length - 1).toBe(1);
  });

  it("removes mine(boat) and nothing else", () => {
    const leaked = applyLeak(source);
    const before = source.split("\n");
    const after = leaked.split("\n");
    expect(after).toHaveLength(before.length);
    const changed = after.filter((line, i) => line !== before[i]);
    expect(changed).toHaveLength(1);
    expect(changed[0]).toBe("          " + LEAKED.trimStart());
    expect(changed[0]).not.toContain("mine(boat)");
  });

  it("throws when the anchor is missing or ambiguous", () => {
    expect(() => applyLeak("no anchor here")).toThrow(/exactly one anchor/);
    expect(() => applyLeak(ANCHOR + "\n" + ANCHOR)).toThrow(
      /exactly one anchor/,
    );
    expect(() => applyLeak(undefined)).toThrow(TypeError);
  });
});

describe("the demo's verdict", () => {
  const trap = "A/B: GET /v1/destinations/:slug/boats/next";
  const failLine = (title: string) =>
    ` FAIL  |api| apps/api/test/tenancy/enumerate.test.ts > tenant A/B rows > ${title}`;
  const passLine = (title: string) =>
    ` ✓  |api| apps/api/test/tenancy/enumerate.test.ts > tenant A/B rows > ${title} 12ms`;

  it("accepts a failure record for the exact trap case", () => {
    expect(trapFired(failLine(trap), trap)).toBe(true);
  });

  it("refuses a passing trap case even when another case failed", () => {
    // The verbose reporter prints the trap's name for a pass too: only a FAIL
    // record for that exact case proves the leak was caught.
    const output = [
      passLine(trap),
      failLine("A/B: GET /v1/destinations/:slug/places"),
    ].join("\n");
    expect(trapFired(output, trap)).toBe(false);
  });

  it("refuses a failure record for a longer or shorter title", () => {
    expect(trapFired(failLine(trap + "?limit=20"), trap)).toBe(false);
    expect(trapFired(failLine(trap.slice(0, -1)), trap)).toBe(false);
  });
});
