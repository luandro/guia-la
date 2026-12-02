import { readFileSync } from "node:fs";

import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Trap `d14-hardcoded-string` (decision D-14) — FIXTURE stage.
 *
 * Failure class: a user-facing literal lives in a component instead of the
 * i18n layer, so it never gets translated. The ESLint rule that catches it
 * lands in PR 05-7; this trap guards the fixture and its expected-verdict
 * manifest so the rule is written against a fixed input.
 *
 * The fixture is parsed with the TypeScript compiler API, not matched as
 * text: comments are not AST nodes, so an explanatory comment mentioning
 * `Entrar` cannot keep the violating case green after the real JSX literal is
 * replaced with `t(...)`. The assertions are by violation kind — JSX text and
 * a string-valued JSX attribute — because PR 05-7's rule must report both.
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

/**
 * Every user-facing literal the proposed rule would flag: non-whitespace JSX
 * text and a JSX attribute whose value is a string literal. The AST has no
 * comment nodes, so comments are stripped by construction.
 */
function jsxLiteralSites(source: string, fileName: string): Violation[] {
  const sourceFile = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const sites: Violation[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isJsxText(node)) {
      const literal = node.text.trim();
      if (literal.length > 0) {
        sites.push({ kind: "jsx-text", literal });
      }
    } else if (ts.isJsxAttribute(node)) {
      const { initializer } = node;
      if (initializer && ts.isStringLiteral(initializer)) {
        sites.push({
          kind: "jsx-attribute",
          attribute: node.name.getText(sourceFile),
          literal: initializer.text,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return sites;
}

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
    const found = jsxLiteralSites(read("violating.tsx"), "violating.tsx");
    const violating = manifest.cases.find(
      (entry) => entry.file === "violating.tsx",
    );
    const expected = violating?.violations ?? [];

    // The AST finds exactly the sites the manifest promises, and each one is
    // the expected kind: visible text plus the accessible name literal.
    expect(found).toHaveLength(expected.length);
    expect(found).toContainEqual({ kind: "jsx-text", literal: "Entrar" });
    expect(found).toContainEqual({
      kind: "jsx-attribute",
      attribute: "aria-label",
      literal: "Entrar",
    });
    expect(found).toEqual(expect.arrayContaining(expected));
  });

  it("keeps the clean fixture free of user-facing literals", () => {
    const source = read("clean.tsx");
    // No JSX text and no string-valued attribute anywhere: both labels come
    // from `t(...)` expressions. A literal added anywhere turns this red.
    expect(jsxLiteralSites(source, "clean.tsx")).toEqual([]);
    // Guard against an emptied fixture that trivially has no literals.
    expect(source).toContain('t("common.signIn")');
  });
});
