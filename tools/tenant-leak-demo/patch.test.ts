// 07-12: the deliberate-failure demo cannot rot. It runs in the tools
// project (no Worker imports), against the live repository source.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { ANCHOR, LEAKED, applyLeak } from "./patch.mjs";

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
