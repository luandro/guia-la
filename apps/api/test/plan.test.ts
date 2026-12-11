// The plan flag (07-14): one Worker var picks the limits the API runs under.
// Only the exact string "paid" is paid; everything else reads free, so a
// missing or misspelled var never unlocks paid-only behaviour.
import { describe, expect, it } from "vitest";

import {
  ATTEMPT_TIMEOUT_MS,
  BACKOFF_MS,
  MAX_ATTEMPTS,
  MAX_TARGETS,
} from "../src/ingest/job";
import {
  CRON_WALL_BUDGET_MS,
  D1_ALLOWANCE_MS,
  PLAN_LIMITS,
  QUERIES_PER_TARGET,
  STATION_BOUND_MS,
  STATION_WORST_MS,
  SUBREQUESTS_PER_TARGET,
  rateLimitEnabled,
  readPlan,
} from "../src/plan";

describe("readPlan", () => {
  it('reads the exact string "paid" as paid', () => {
    expect(readPlan("paid")).toBe("paid");
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["uppercase", "PAID"],
    ["another plan", "pro"],
    ["a number", 1],
    ["null", null],
    ["an object", { plan: "paid" }],
  ])("reads %s as free", (_name, raw) => {
    expect(readPlan(raw)).toBe("free");
  });
});

describe("PLAN_LIMITS", () => {
  it("carries the documented per-invocation limits", () => {
    expect(PLAN_LIMITS.free).toMatchObject({
      d1QueriesPerInvocation: 50,
      subrequestsPerInvocation: 50,
    });
    expect(PLAN_LIMITS.paid).toMatchObject({
      d1QueriesPerInvocation: 1000,
      subrequestsPerInvocation: 10_000,
    });
  });

  it("sizes the ingest to the free plan by default: 8 targets", () => {
    expect(PLAN_LIMITS.free.ingestMaxTargets).toBe(8);
    // The constant other code imports is the free value.
    expect(MAX_TARGETS).toBe(PLAN_LIMITS.free.ingestMaxTargets);
  });

  it("derives one station's worst case from the job's attempt constants", () => {
    const backoff = BACKOFF_MS.reduce((sum, ms) => sum + ms, 0);
    expect(STATION_WORST_MS).toBe(MAX_ATTEMPTS * ATTEMPT_TIMEOUT_MS + backoff);
  });

  it("keeps a 60 s margin under the 15-minute Cron Trigger wall time", () => {
    expect(CRON_WALL_BUDGET_MS).toBe(15 * 60_000 - 60_000);
  });

  it("bounds one station by its worst case plus one D1 allowance", () => {
    // The allowance covers the destination reads and the writes after each
    // attempt. It is an allowance, not a measurement: staging measurement is
    // an owner to-do under D-04.
    expect(D1_ALLOWANCE_MS).toBe(10_000);
    expect(STATION_BOUND_MS).toBe(STATION_WORST_MS + D1_ALLOWANCE_MS);
  });

  it("sizes the ingest to 10 targets on paid: wall time is the smallest bound", () => {
    // floor(1000 / 6) = 166 D1 queries, floor(10000 / 4) = 2500 subrequests,
    // floor(840000 / 77000) = 10 stations in one Cron Trigger invocation.
    expect(Math.floor(CRON_WALL_BUDGET_MS / STATION_BOUND_MS)).toBe(10);
    expect(PLAN_LIMITS.paid.ingestMaxTargets).toBe(10);
  });

  it("never exceeds any per-invocation bound", () => {
    for (const plan of ["free", "paid"] as const) {
      const limits = PLAN_LIMITS[plan];
      expect(limits.ingestMaxTargets * QUERIES_PER_TARGET).toBeLessThanOrEqual(
        limits.d1QueriesPerInvocation,
      );
      expect(
        limits.ingestMaxTargets * SUBREQUESTS_PER_TARGET,
      ).toBeLessThanOrEqual(limits.subrequestsPerInvocation);
      expect(limits.ingestMaxTargets * STATION_BOUND_MS).toBeLessThanOrEqual(
        CRON_WALL_BUDGET_MS,
      );
    }
  });
});

describe("rateLimitEnabled", () => {
  const binding = { limit: async () => ({ success: true }) };

  it("is on only for paid with a binding that has limit()", () => {
    expect(rateLimitEnabled("paid", binding)).toBe(true);
  });

  it.each([
    ["the free plan", "free", binding],
    ["no binding", "paid", undefined],
    ["a null binding", "paid", null],
    ["a binding without limit()", "paid", {}],
    ["a limit that is not a function", "paid", { limit: 1 }],
  ] as const)("is off for %s", (_name, plan, raw) => {
    expect(rateLimitEnabled(plan, raw)).toBe(false);
  });
});
