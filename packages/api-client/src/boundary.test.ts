// Boundary guard (07-4d): packages/contracts and packages/api-client are the
// shared surface, so neither may reach the data layer or the Worker runtime.
// The scan covers package.json dependencies, tsconfig `types`, import/export
// specifiers (value, type-only and dynamic) and triple-slash references.
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { describe, expect, it } from "vitest";

const HERE = import.meta.dirname;
const API_CLIENT = resolve(HERE, "..");
const CONTRACTS = resolve(HERE, "../../contracts");
const ROOT = resolve(HERE, "../../..");
const DB = join(ROOT, "packages/db");
const APPS = join(ROOT, "apps");

const FORBIDDEN_PACKAGES: { pattern: RegExp; why: string }[] = [
  { pattern: /^@guia-la\/db(?:\/|$)/, why: "@guia-la/db" },
  { pattern: /^drizzle-orm(?:\/|$)/, why: "drizzle-orm" },
  { pattern: /^@cloudflare\//, why: "@cloudflare/*" },
  { pattern: /^hono(?:\/|$)/, why: "hono" },
  { pattern: /^wrangler(?:\/|$)/, why: "wrangler" },
];

// `from "x"` (import/export), `import("x")` and `import "x"`.
const SPECIFIER = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;
const REFERENCE =
  /^\s*\/\/\/\s*<reference\s+(types|path)\s*=\s*["']([^"']+)["']/gm;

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

/** Every forbidden specifier in one source file's text. */
export function scanSource(file: string, text: string): Violation[] {
  const violations: Violation[] = [];
  const check = (specifier: string) => {
    const why = forbidden(specifier, file);
    if (why !== null) violations.push({ file, specifier, why });
  };
  for (const match of text.matchAll(SPECIFIER)) check(match[1]!);
  for (const match of text.matchAll(REFERENCE)) check(match[2]!);
  return violations;
}

function sourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(path));
    // This file holds the forbidden samples on purpose; scanning it would
    // always fail. The samples below prove the scanner itself can fail.
    else if (SOURCE_FILE.test(entry.name) && entry.name !== "boundary.test.ts")
      files.push(path);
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
