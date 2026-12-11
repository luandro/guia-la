import { describe, expect, it } from "vitest";

import { fastGateSeconds, main, parseLimit, percentile } from "./stats.mjs";

/** Review fixes for PR 05-10: mutation-resistant stats and input validation. */

const job = (
  name: string,
  start: string | null,
  end: string | null,
  conclusion = "success",
) => ({
  name,
  startedAt: start,
  completedAt: end,
  conclusion,
});
const t = (hms: string) => `2026-12-02T${hms}Z`;

describe("percentile", () => {
  it("uses ceil, not round or floor", () => {
    expect(percentile([1, 2, 3], 40)).toBe(2); // 1.2 -> 2
    expect(percentile([10, 20, 30, 40, 50], 21)).toBe(20); // 1.05 -> 2
    expect(percentile([1, 2, 3], 34)).toBe(2); // 1.02 -> 2
  });
  it("is exact where float division rounds up (p 7, n 100)", () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(v, 7)).toBe(7);
  });
  it("rejects p outside (0, 100]", () => {
    for (const p of [0, -1, 100.5, Number.NaN]) {
      expect(() => percentile([1, 2], p)).toThrow(/percentile/);
    }
    expect(percentile([1, 2], 100)).toBe(2);
  });
});

describe("fastGateSeconds", () => {
  const fast = [
    job("Secret scan (trufflehog)", t("10:00:05"), t("10:00:40")),
    job("Docs checks", t("10:00:06"), t("10:01:30")),
    job("Workspace checks", t("10:00:05"), t("10:04:05")),
    job("CodeQL analyze (actions)", t("10:00:07"), t("10:02:00")),
  ];
  it("ignores non-required jobs that started earlier", () => {
    const jobs = [
      ...fast,
      job("Visual baselines (not required)", t("09:58:00"), t("10:09:00")),
      job("Storybook + app a11y (not required)", t("09:59:00"), t("10:08:00")),
      job("Fast gate", t("10:05:02"), t("10:05:10")),
    ];
    expect(fastGateSeconds(jobs)).toBe(305);
  });
  it("uses the earliest fast start, not the latest", () => {
    const jobs = [...fast, job("Fast gate", t("10:05:02"), t("10:05:10"))];
    expect(fastGateSeconds(jobs)).toBe(305);
  });
  it("accepts a failed gate, rejects skipped and cancelled", () => {
    const g = (c: string) => [
      ...fast,
      job("Fast gate", t("10:05:02"), t("10:05:10"), c),
    ];
    expect(fastGateSeconds(g("failure"))).toBe(305);
    expect(fastGateSeconds(g("skipped"))).toBeNull();
    expect(fastGateSeconds(g("cancelled"))).toBeNull();
  });
  it("returns null when only the gate itself has a start", () => {
    const jobs = [
      job("Workspace checks", null, null, "skipped"),
      job("Fast gate", t("10:05:02"), t("10:05:10")),
    ];
    expect(fastGateSeconds(jobs)).toBeNull();
  });
  it("treats Go zero-time and unparseable stamps as missing", () => {
    const zero = "0001-01-01T00:00:00Z";
    const jobs = [
      job("Workspace checks", zero, zero, "skipped"),
      job("Docs checks", "garbage", t("10:01:00")),
      job("Fast gate", t("10:05:02"), t("10:05:10")),
    ];
    expect(fastGateSeconds(jobs)).toBeNull();
    const ok = [
      ...jobs,
      job("Secret scan (trufflehog)", t("10:00:05"), t("10:00:40")),
    ];
    expect(fastGateSeconds(ok)).toBe(305);
  });
  it("returns null for a negative duration", () => {
    const jobs = [
      job("Workspace checks", t("10:06:00"), t("10:07:00")),
      job("Fast gate", t("10:05:02"), t("10:05:10")),
    ];
    expect(fastGateSeconds(jobs)).toBeNull();
  });
});

describe("limit validation", () => {
  it("accepts positive integers only", () => {
    expect(parseLimit("20")).toBe(20);
    expect(parseLimit(undefined)).toBe(20);
    for (const bad of ["0", "-3", "2.5", "abc", "1e3x"]) {
      expect(() => parseLimit(bad)).toThrow(/limit/);
    }
  });
  it("main refuses a bad limit before calling gh", () => {
    let called = false;
    const gh = () => {
      called = true;
      return "[]";
    };
    expect(main({ gh, limit: 0, log: () => {} })).toBe(2);
    expect(called).toBe(false);
  });
});
