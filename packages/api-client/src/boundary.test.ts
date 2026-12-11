// Boundary guard (07-4d): packages/contracts and packages/api-client are the
// shared surface, so neither may reach the data layer or the Worker runtime.
// The scan covers package.json dependencies, tsconfig `types`, and every module
// specifier the TypeScript parser finds: import/export-from, import type,
// import = require, dynamic import(), require(), `import()` in a type,
// triple-slash references and, in a JS file, JSDoc type imports.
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
  const kind = scriptKind(file);
  const source = ts.createSourceFile(
    file,
    text,
    {
      languageVersion: ts.ScriptTarget.Latest,
      // JSDoc types are parsed only on request; a JS file's imports can sit there.
      jsDocParsingMode: ts.JSDocParsingMode.ParseAll,
    },
    true,
    kind,
  );
  const specifiers: string[] = [];
  const readTags = new Set<ts.JSDocTag>();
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
    } else if (ts.isImportTypeNode(node)) {
      // `typeof import("m")` and `import("m").T` reach the module's types.
      if (ts.isLiteralTypeNode(node.argument)) add(node.argument.literal);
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
    // forEachChild never enters a node's JSDoc. In a JS file the checker
    // reads its types, so `@type {import("m")}` and `@import ... from "m"`
    // reach the module. The accessor also hands a comment to the nodes it
    // was written on, so each tag is read once.
    if (kind === ts.ScriptKind.JS || kind === ts.ScriptKind.JSX) {
      for (const part of ts.getJSDocCommentsAndTags(node)) {
        for (const tag of ts.isJSDoc(part) ? (part.tags ?? []) : [part]) {
          if (readTags.has(tag)) continue;
          readTags.add(tag);
          const type = (tag as ts.JSDocTag & { typeExpression?: ts.Node })
            .typeExpression;
          if (type !== undefined) visit(type);
          if (ts.isJSDocImportTag(tag)) add(tag.moduleSpecifier);
        }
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
    const tsFile = join(CONTRACTS, "src/sample.ts");
    const jsFile = join(CONTRACTS, "src/sample.js");
    const samples: [file: string, source: string][] = [
      [tsFile, 'import { db } from "@guia-la/db";'],
      [tsFile, 'import type { Table } from "drizzle-orm/sqlite-core";'],
      [tsFile, 'import { Hono } from "hono";'],
      [tsFile, 'import type { D1Database } from "@cloudflare/workers-types";'],
      [tsFile, 'import "wrangler";'],
      [tsFile, 'const db = await import("@guia-la/db");'],
      [tsFile, 'const hono = require("hono");'],
      [tsFile, 'const db = require("@guia-la/db");'],
      [tsFile, 'import db = require("drizzle-orm");'],
      [tsFile, 'export * from "../../../apps/api/src/app";'],
      [tsFile, 'export { x } from "hono";'],
      [tsFile, 'import { x } from "../../db/src/index";'],
      [tsFile, '/// <reference types="@cloudflare/workers-types" />'],
      [tsFile, '/// <reference path="../../db/src/index.ts" />'],
      // `import()` in a type reaches the module's types.
      [tsFile, 'type H = typeof import("hono");'],
      [tsFile, 'type Db = import("@guia-la/db").Db;'],
      // In a JS file the checker reads JSDoc types.
      [jsFile, '/** @type {import("hono")} */\nconst app = null;'],
      [
        jsFile,
        '/** @param {import("@guia-la/db").Db} db */\nfunction run(db) {}',
      ],
      [
        jsFile,
        '/** @import { Hono } from "wrangler" */\nexport const app = null;',
      ],
    ];
    for (const [file, source] of samples) {
      expect(scanSource(file, source), source).not.toEqual([]);
    }
  });

  it("reads the module behind each import type and JSDoc form", () => {
    const tsFile = join(CONTRACTS, "src/sample.ts");
    const jsFile = join(CONTRACTS, "src/sample.js");
    expect(specifiersIn(tsFile, 'type H = typeof import("hono");')).toEqual([
      "hono",
    ]);
    expect(specifiersIn(tsFile, 'type Db = import("@guia-la/db").Db;')).toEqual(
      ["@guia-la/db"],
    );
    expect(
      specifiersIn(jsFile, '/** @type {import("hono")} */\nconst app = null;'),
    ).toEqual(["hono"]);
    expect(
      specifiersIn(
        jsFile,
        '/** @param {import("@guia-la/db").Db} db */\nfunction run(db) {}',
      ),
    ).toEqual(["@guia-la/db"]);
    expect(
      specifiersIn(
        jsFile,
        '/** @import { Hono } from "wrangler" */\nexport const app = null;',
      ),
    ).toEqual(["wrangler"]);
  });

  it("ignores import-shaped text that is only a string", () => {
    const tsFile = join(CONTRACTS, "src/sample.ts");
    const jsFile = join(CONTRACTS, "src/sample.js");
    expect(
      scanSource(tsFile, "const example = 'import { Hono } from \"hono\"';"),
    ).toEqual([]);
    expect(
      scanSource(
        jsFile,
        'const example = "/** @type {import(\\"hono\\")} */";',
      ),
    ).toEqual([]);
  });

  it("ignores a module text the parser cannot read", () => {
    const tsFile = join(CONTRACTS, "src/sample.ts");
    const jsFile = join(CONTRACTS, "src/sample.js");
    for (const source of [
      "type H = typeof import(name);",
      "const hono = require(`hono/${name}`);",
      'const hono = await import("hono" + "/client");',
    ]) {
      expect(scanSource(tsFile, source), source).toEqual([]);
    }
    expect(
      specifiersIn(
        jsFile,
        '/** @type {import(name)} */\nconst app = null;\n/** plain prose: import("hono") */\nconst other = null;',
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
