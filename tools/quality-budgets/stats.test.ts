import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";

import {
  FAST_JOBS,
  fastGateSeconds,
  main,
  percentile,
  summarize,
} from "./stats.mjs";

/**
 * Fast-gate timing statistics (Phase 05, PR 05-10). The budget number in
 * docs/quality/budgets.md must be reproducible from gh JSON, so the maths
 * and the job selection are pinned here.
 */

const job = (
  name: string,
  start: string,
  end: string,
  conclusion = "success",
) => ({
  name,
  startedAt: `2026-12-02T${start}Z`,
  completedAt: `2026-12-02T${end}Z`,
  conclusion,
});

describe("percentile (nearest rank)", () => {
  it("returns the ceil(p*n)th smallest value", () => {
    const v = [5, 1, 3, 2, 4, 10, 9, 8, 7, 6];
    expect(percentile(v, 50)).toBe(5);
    expect(percentile(v, 95)).toBe(10);
    expect(percentile([42], 95)).toBe(42);
  });
  it("throws on an empty sample instead of reporting zero", () => {
    expect(() => percentile([], 50)).toThrow(/empty/);
  });
});

describe("fastGateSeconds", () => {
  const jobs = [
    job("Secret scan (trufflehog)", "10:00:05", "10:00:40"),
    job("Docs checks", "10:00:06", "10:01:30"),
    job("Workspace checks", "10:00:05", "10:04:05"),
    job("CodeQL analyze (actions)", "10:00:07", "10:02:00"),
    job("CodeQL analyze (javascript-typescript)", "10:00:07", "10:05:00"),
    job("Fast gate", "10:05:02", "10:05:10"),
    job("Visual baselines (not required)", "10:00:05", "10:09:00"),
    job("Storybook + app a11y (not required)", "10:00:05", "10:08:00"),
  ];
  it("spans the first fast job start to the Fast gate end, ignoring non-required jobs", () => {
    expect(fastGateSeconds(jobs)).toBe(5 * 60 + 5);
  });
  it("returns null when the Fast gate job is missing or not completed", () => {
    expect(
      fastGateSeconds(jobs.filter((j) => j.name !== "Fast gate")),
    ).toBeNull();
    expect(
      fastGateSeconds(
        jobs.map((j) =>
          j.name === "Fast gate" ? { ...j, completedAt: null } : j,
        ),
      ),
    ).toBeNull();
  });
  it("returns null for a cancelled Fast gate (concurrency superseded the run)", () => {
    const c = jobs.map((j) =>
      j.name === "Fast gate" ? { ...j, conclusion: "cancelled" } : j,
    );
    expect(fastGateSeconds(c)).toBeNull();
  });
});

describe("summarize", () => {
  it("reports n, p50, p95 and max", () => {
    expect(summarize([60, 120, 180, 240])).toEqual({
      n: 4,
      p50: 120,
      p95: 240,
      max: 240,
    });
  });
});

describe("FAST_JOBS", () => {
  it("matches the Fast gate needs and job names in ci.yml", () => {
    const ci = parseYaml(
      readFileSync(
        new URL("../../.github/workflows/ci.yml", import.meta.url),
        "utf8",
      ),
    );
    const needs = [...ci.jobs.gate.needs].sort();
    expect(
      FAST_JOBS.filter((j: { id: string }) => j.id !== "gate")
        .map((j: { id: string }) => j.id)
        .sort(),
    ).toEqual(needs);
    for (const j of FAST_JOBS as { id: string; prefix: string }[]) {
      expect(ci.jobs[j.id].name.startsWith(j.prefix)).toBe(true);
    }
  });
});

describe("main", () => {
  it("lists runs, fetches jobs per run and prints p50/p95 from gh JSON", () => {
    const calls: string[][] = [];
    const gh = (args: string[]) => {
      calls.push(args);
      if (args[0] === "run" && args[1] === "list") {
        return JSON.stringify([
          {
            databaseId: 1,
            event: "push",
            headBranch: "main",
            conclusion: "success",
          },
          {
            databaseId: 2,
            event: "pull_request",
            headBranch: "x",
            conclusion: "success",
          },
          {
            databaseId: 3,
            event: "pull_request",
            headBranch: "y",
            conclusion: "cancelled",
          },
        ]);
      }
      const id = args[2];
      const end = id === "1" ? "10:02:00" : "10:04:00";
      return JSON.stringify({
        jobs: [
          job("Workspace checks", "10:00:00", "10:01:30"),
          job(
            "Fast gate",
            "10:01:31",
            end,
            id === "3" ? "cancelled" : "success",
          ),
        ],
      });
    };
    const out: string[] = [];
    const code = main({ gh, limit: 20, log: (l: string) => out.push(l) });
    expect(code).toBe(0);
    const text = out.join("\n");
    expect(calls[0]).toContain("--limit");
    expect(text).toMatch(/runs measured: 2/);
    expect(text).toMatch(/excluded: 1/);
    expect(text).toMatch(/p50 120s/);
    expect(text).toMatch(/p95 240s/);
  });
  it("fails when no run can be measured", () => {
    const gh = () => JSON.stringify([]);
    expect(main({ gh, limit: 20, log: () => {} })).toBe(1);
  });
});
