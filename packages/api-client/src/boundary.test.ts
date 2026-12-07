// Boundary guard (07-4d): packages/contracts and packages/api-client are the
// shared surface, so neither may reach the data layer or the Worker runtime.
// The scan covers package.json dependencies, tsconfig `types`, and every module
// specifier the TypeScript parser finds: import/export-from, import type,
// import = require, dynamic import(), require() and triple-slash references.
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";
import * as ts from "typescript";

const HERE = import.meta.dirname;
const API_CLIENT = resolve(HERE, "..");
const CONTRACTS = resolve(HERE, "../../contracts");
const ROOT = resolve(HERE, "../../..");
const DB = join(ROOT, "packages/db");
const APPS = join(ROOT, "apps");
/** The only source file allowed to hold forbidden imports as samples. */
const SCANNER_FILE = resolve(HERE, "boundary.test.ts");

const FORBIDDEN_PACKAGES: { pattern: RegExp; why: string }[] = [
  { pattern: /^@guia-la\/db(?:\/|$)/, why: "@guia-la/db" },
  { pattern: /^drizzle-orm(?:\/|$)/, why: "drizzle-orm" },
  { pattern: /^@cloudflare\//, why: "@cloudflare/*" },
  { pattern: /^hono(?:\/|$)/, why: "hono" },
  { pattern: /^wrangler(?:\/|$)/, why: "wrangler" },
];

const SOURCE_FILE = /\.(?:[cm]?[jt]sx?)$/;

export interface Violation {
  file: string;
  specifier: string;
  why: string;
}

function inside(target: string, dir: string): boolean {
  return target === dir || target.startsWith(dir + sep);
}

/** Why `specifier` is forbidden at `fromFile`, or null when it is allowed. */
export function forbidden(specifier: string, fromFile: string): string | null {
  for (const { pattern, why } of FORBIDDEN_PACKAGES) {
    if (pattern.test(specifier)) return why;
  }
  if (specifier.startsWith(".")) {
    const target = resolve(fromFile, "..", specifier);
    if (inside(target, DB)) return "relative import into packages/db";
    if (inside(target, APPS)) return "relative import into apps/";
  }
  return null;
}

function scriptKind(file: string): ts.ScriptKind {
  if (file.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (file.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (/\.(?:[cm]?ts)$/.test(file)) return ts.ScriptKind.TS;
  return ts.ScriptKind.JS;
}

function literalText(node: ts.Expression | undefined): string | null {
  if (node === undefined) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  return null;
}

/**
 * Every module specifier in one source text, collected from the TypeScript
 * AST so a string that merely looks like an import is not a violation.
 */
export function specifiersIn(file: string, text: string): string[] {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    scriptKind(file),
  );
  const specifiers: string[] = [];
  const add = (node: ts.Expression | undefined) => {
    const specifier = literalText(node);
    if (specifier !== null) specifiers.push(specifier);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      add(node.moduleSpecifier);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      add(node.moduleSpecifier);
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      add(node.moduleReference.expression);
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        add(node.arguments[0]);
      } else if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === "require"
      ) {
        add(node.arguments[0]);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  for (const reference of source.referencedFiles) {
    specifiers.push(reference.fileName);
  }
  for (const reference of source.typeReferenceDirectives) {
    specifiers.push(reference.fileName);
  }
  return specifiers;
}

/** Every forbidden specifier in one source file's text. */
export function scanSource(file: string, text: string): Violation[] {
  const violations: Violation[] = [];
  for (const specifier of specifiersIn(file, text)) {
    const why = forbidden(specifier, file);
    if (why !== null) violations.push({ file, specifier, why });
  }
  return violations;
}

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(path));
    // Only the scanner itself holds the forbidden samples on purpose;
    // scanning it would always fail. Compare the exact path, not the name.
    else if (SOURCE_FILE.test(entry.name) && resolve(path) !== SCANNER_FILE) {
      files.push(path);
    }
  }
  return files;
}

const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

function packageViolations(dir: string): Violation[] {
  const file = join(dir, "package.json");
  const pkg = JSON.parse(readFileSync(file, "utf8")) as Record<
    (typeof DEPENDENCY_FIELDS)[number],
    Record<string, string> | undefined
  >;
  const violations: Violation[] = [];
  for (const field of DEPENDENCY_FIELDS) {
    for (const name of Object.keys(pkg[field] ?? {})) {
      const why = forbidden(name, file);
      if (why !== null) violations.push({ file, specifier: name, why });
    }
  }
  return violations;
}

function tsconfigViolations(dir: string): Violation[] {
  const file = join(dir, "tsconfig.json");
  const config = JSON.parse(readFileSync(file, "utf8")) as {
    compilerOptions?: { types?: string[] };
  };
  const violations: Violation[] = [];
  for (const name of config.compilerOptions?.types ?? []) {
    const why = forbidden(name, file);
    if (why !== null) violations.push({ file, specifier: name, why });
  }
  return violations;
}

describe("package boundary", () => {
  it.each([CONTRACTS, API_CLIENT])(
    "%s stays outside packages/db, apps/, Drizzle and Cloudflare",
    (dir) => {
      const files = sourceFiles(join(dir, "src"));
      expect(files.length).toBeGreaterThan(0);
      const violations = [
        ...packageViolations(dir),
        ...tsconfigViolations(dir),
        ...files.flatMap((file) =>
          scanSource(file, readFileSync(file, "utf8")),
        ),
      ];
      expect(violations).toEqual([]);
    },
  );

  it("flags every forbidden import form", () => {
    const sampleFile = join(CONTRACTS, "src/sample.ts");
    const samples = [
      'import { db } from "@guia-la/db";',
      'import type { Table } from "drizzle-orm/sqlite-core";',
      'import { Hono } from "hono";',
      'import type { D1Database } from "@cloudflare/workers-types";',
      'import "wrangler";',
      'const db = await import("@guia-la/db");',
      'const hono = require("hono");',
      'const db = require("@guia-la/db");',
      'import db = require("drizzle-orm");',
      'export * from "../../../apps/api/src/app";',
      'export { x } from "hono";',
      'import { x } from "../../db/src/index";',
      '/// <reference types="@cloudflare/workers-types" />',
      '/// <reference path="../../db/src/index.ts" />',
    ];
    for (const source of samples) {
      expect(scanSource(sampleFile, source), source).not.toEqual([]);
    }
  });

  it("ignores import-shaped text that is only a string", () => {
    const sampleFile = join(CONTRACTS, "src/sample.ts");
    expect(
      scanSource(
        sampleFile,
        "const example = 'import { Hono } from \"hono\"';",
      ),
    ).toEqual([]);
  });

  it("allows plain zod and contract imports", () => {
    const sampleFile = join(CONTRACTS, "src/sample.ts");
    expect(
      scanSource(
        sampleFile,
        'import { z } from "zod";\nimport type { BoatData } from "./boats";\nexport * from "@guia-la/core";',
      ),
    ).toEqual([]);
  });
});
