import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { testTimeoutFrom } from "./test-timeout";

const BASE = 5_000;

const throwsNamingVariable = (value: string) => {
  expect(() =>
    testTimeoutFrom({ VITEST_TEST_TIMEOUT_MS: value }, BASE),
  ).toThrow(/VITEST_TEST_TIMEOUT_MS/);
};

describe("testTimeoutFrom", () => {
  it("returns the base when the variable is unset", () => {
    expect(testTimeoutFrom({}, BASE)).toBe(BASE);
  });

  it("returns the base when the variable is empty", () => {
    expect(testTimeoutFrom({ VITEST_TEST_TIMEOUT_MS: "" }, BASE)).toBe(BASE);
  });

  it("returns a larger value from the environment", () => {
    expect(testTimeoutFrom({ VITEST_TEST_TIMEOUT_MS: "60000" }, BASE)).toBe(
      60_000,
    );
  });

  it("never lowers a larger base", () => {
    expect(testTimeoutFrom({ VITEST_TEST_TIMEOUT_MS: "2000" }, 20_000)).toBe(
      20_000,
    );
  });

  it("accepts the lower and upper bounds", () => {
    expect(testTimeoutFrom({ VITEST_TEST_TIMEOUT_MS: "1" }, 1)).toBe(1);
    expect(testTimeoutFrom({ VITEST_TEST_TIMEOUT_MS: "600000" }, BASE)).toBe(
      600_000,
    );
  });

  it("rejects zero", () => {
    throwsNamingVariable("0");
  });

  it("rejects a negative number", () => {
    throwsNamingVariable("-5000");
  });

  it("rejects a decimal", () => {
    throwsNamingVariable("5000.5");
  });

  it("rejects text", () => {
    throwsNamingVariable("sixty seconds");
    throwsNamingVariable("5000ms");
  });

  it("rejects a value above the maximum", () => {
    throwsNamingVariable("600001");
  });
});

describe("CI keeps the default timeout", () => {
  it("no workflow sets VITEST_TEST_TIMEOUT_MS", () => {
    const workflows = join(import.meta.dirname, "../../.github/workflows");
    const offenders = readdirSync(workflows).filter((name) =>
      readFileSync(join(workflows, name), "utf8").includes(
        "VITEST_TEST_TIMEOUT_MS",
      ),
    );
    expect(offenders).toEqual([]);
  });
});
