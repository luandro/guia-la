import { readFileSync } from "node:fs";

import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import plugin from "./index.mjs";

/**
 * Rule contract for `i18n/no-user-facing-literal` (D-14, PR 05-7a).
 *
 * The D-14 trap fixtures are the corpus: the violating file must report
 * exactly the verdicts in expected.json, the clean file nothing. The extra
 * cases pin the allow-list and the attribute forms.
 */

const FIXTURES = new URL(
  "../../packages/testing/regressions/fixtures/d14-hardcoded-string/",
  import.meta.url,
);

interface ExpectedViolation {
  kind: "jsx-text" | "jsx-attribute";
  literal: string;
  attribute?: string;
}
interface Manifest {
  ruleId: string;
  cases: {
    file: string;
    expected: "error" | "none";
    violations?: ExpectedViolation[];
  }[];
}

const manifest = JSON.parse(
  readFileSync(new URL("expected.json", FIXTURES), "utf8"),
) as Manifest;

function lint(source: string, filename = "component.tsx") {
  const linter = new Linter();
  return linter.verify(
    source,
    [
      {
        files: ["**/*.tsx"],
        languageOptions: { parser: tseslint.parser },
        plugins: { i18n: plugin },
        rules: { [manifest.ruleId]: "error" },
      },
    ],
    filename,
  );
}

describe("i18n/no-user-facing-literal on the D-14 fixtures", () => {
  it("uses the rule id the manifest pins", () => {
    expect(manifest.ruleId).toBe("i18n/no-user-facing-literal");
  });

  it("reports exactly the expected violations in violating.tsx", () => {
    const entry = manifest.cases.find((c) => c.file === "violating.tsx");
    const expected = entry?.violations ?? [];
    const messages = lint(
      readFileSync(new URL("violating.tsx", FIXTURES), "utf8"),
      "violating.tsx",
    );
    expect(messages.every((m) => m.ruleId === manifest.ruleId)).toBe(true);
    const found = messages.map((m) => ({
      kind: m.messageId === "jsxText" ? "jsx-text" : "jsx-attribute",
      literal: /literal "([^"]*)"/.exec(m.message)?.[1],
      ...(m.messageId === "jsxAttribute"
        ? { attribute: /in "([^"]*)"/.exec(m.message)?.[1] }
        : {}),
    }));
    expect(found).toHaveLength(expected.length);
    expect(found).toEqual(expect.arrayContaining(expected));
  });

  it("reports nothing in clean.tsx", () => {
    expect(
      lint(readFileSync(new URL("clean.tsx", FIXTURES), "utf8"), "clean.tsx"),
    ).toEqual([]);
  });
});

describe("i18n/no-user-facing-literal forms", () => {
  const ids = (src: string) => lint(src).map((m) => m.messageId);

  it("flags a braced string literal child and attribute", () => {
    expect(ids('const a = <p>{"Hello"}</p>;')).toEqual(["jsxText"]);
    expect(ids('const a = <i aria-label={"Close"} />;')).toEqual([
      "jsxAttribute",
    ]);
  });

  it("flags template literals with letters, not pure expressions", () => {
    expect(ids("const a = <i title={`Close ${n}`} />;")).toEqual([
      "jsxAttribute",
    ]);
    expect(ids("const a = <i title={`${n}`} />;")).toEqual([]);
    expect(ids("const a = <p>{`Hi ${n}`}</p>;")).toEqual(["jsxText"]);
  });

  it("flags every user-facing attribute", () => {
    for (const attr of [
      "accessibilityLabel",
      "accessibilityHint",
      "aria-label",
      "title",
      "placeholder",
      "alt",
    ]) {
      expect(ids(`const a = <i ${attr}="Texto" />;`)).toEqual(["jsxAttribute"]);
    }
  });

  it("allows non-letter text, non-user-facing attributes and t() calls", () => {
    expect(ids("const a = <p>{1}  &middot; 12:30 / 5% - </p>;")).toEqual([]);
    expect(ids("const a = <p>—</p>;")).toEqual([]);
    expect(ids('const a = <i testID="home-title" role="button" />;')).toEqual(
      [],
    );
    expect(ids('const a = <i aria-label="" title={"  "} />;')).toEqual([]);
    expect(ids('const a = <i aria-label={t("x")} />;')).toEqual([]);
  });

  it("honours an explicit eslint-disable with a reason", () => {
    const src = [
      "const a = (",
      "  // eslint-disable-next-line i18n/no-user-facing-literal -- brand name",
      "  <p>Guia.la</p>",
      ");",
    ].join("\n");
    expect(ids(src)).toEqual([]);
  });

  it("reports file position", () => {
    const [m] = lint("const a = (\n  <p>Oi</p>\n);");
    expect(m?.line).toBe(2);
  });
});
