import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/**
 * Trap `d14-hardcoded-string` (decision D-14) — FIXTURE stage.
 *
 * Failure class: a user-facing literal lives in a component instead of the
 * i18n layer, so it never gets translated. The ESLint rule that catches it
 * lands in PR 05-7; this trap guards the fixture and its expected-verdict
 * manifest so the rule is written against a fixed input.
 *
 * It does not pretend to run the rule: asserting "ESLint reports nothing
 * today" would be a mocked success. The assertion here is that the violating
 * fixture still represents the violation and the clean one still does not.
 */

interface Violation {
  kind: "jsx-text" | "jsx-attribute";
  literal: string;
  attribute?: string;
}

interface ExpectedCase {
  file: string;
  expected: "error" | "none";
  violations?: Violation[];
  reason?: string;
}

interface Manifest {
  ruleId: string;
  cases: ExpectedCase[];
}

const DIR = new URL("./fixtures/d14-hardcoded-string/", import.meta.url);

function read(name: string): string {
  return readFileSync(new URL(name, DIR), "utf8");
}

const manifest = JSON.parse(read("expected.json")) as Manifest;

describe("d14-hardcoded-string (D-14: literal outside the i18n layer)", () => {
  it("declares a two-case verdict manifest for the PR 05-7 rule", () => {
    expect(manifest.ruleId).toMatch(/^[a-z0-9-]+\/[a-z0-9-]+$/);
    expect(manifest.cases.map((entry) => entry.file)).toEqual([
      "violating.tsx",
      "clean.tsx",
    ]);
    expect(manifest.cases.map((entry) => entry.expected)).toEqual([
      "error",
      "none",
    ]);
  });

  it("keeps the violating fixture a real violation (JSX text + attribute)", () => {
    const source = read("violating.tsx");
    const violating = manifest.cases.find(
      (entry) => entry.file === "violating.tsx",
    );
    expect(violating?.violations).toHaveLength(2);
    for (const violation of violating?.violations ?? []) {
      expect(source).toContain(violation.literal);
    }
    expect(
      violating?.violations?.some(
        (violation) =>
          violation.kind === "jsx-attribute" &&
          violation.attribute === "aria-label",
      ),
    ).toBe(true);
  });

  it("keeps the clean fixture free of user-facing literals", () => {
    const source = read("clean.tsx");
    expect(source).toContain('t("common.signIn")');
    expect(source).not.toContain('"Entrar"');
    expect(source).not.toContain(">Entrar<");
  });
});
