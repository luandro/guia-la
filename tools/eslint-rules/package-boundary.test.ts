// Lint guard (07-4d round 2): `no-restricted-imports` reads import and export
// declarations and `import x = require()` only. It never sees `require()`,
// `import()` or `import()` types, so those need `no-restricted-syntax`. The
// module text may be a string literal or a template literal without
// substitutions (round 3). The boundary test is the gate that fails
// `pnpm test`; this keeps the same error in the editor.
import { ESLint } from "eslint";
import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");

/** The two shared packages the rule protects, and one it must leave alone. */
const CONTRACTS = "packages/contracts/src/sample.ts";
const API_CLIENT = "packages/api-client/src/sample.ts";
const API = "apps/api/src/sample.ts";

const FORBIDDEN = [
  "@guia-la/db",
  "@guia-la/db/test-support",
  "drizzle-orm",
  "drizzle-orm/d1",
  "@cloudflare/workers-types",
  "hono",
  "hono/client",
  "wrangler",
];

const BOUNDARY_RULES = ["no-restricted-imports", "no-restricted-syntax"];
const all = (rule: string) => FORBIDDEN.map(() => rule);

let eslint: ESLint;
beforeAll(() => {
  eslint = new ESLint({ cwd: ROOT });
}, 120_000);

/** The boundary rule ids reported for one source text at one path. */
async function boundaryRuleIds(source: string, filePath: string) {
  const [result] = await eslint.lintText(source, { filePath });
  return (result?.messages ?? [])
    .map((message) => message.ruleId)
    .filter((ruleId): ruleId is string =>
      BOUNDARY_RULES.includes(ruleId ?? ""),
    );
}

const quoted = FORBIDDEN.map((specifier) => JSON.stringify(specifier));

describe("package boundary lint (contracts and api-client)", () => {
  it.each([CONTRACTS, API_CLIENT])(
    "flags require() of every forbidden module in %s",
    async (file) => {
      const source = quoted.map((s) => `require(${s});`).join("\n");
      expect(await boundaryRuleIds(source, file)).toEqual(
        all("no-restricted-syntax"),
      );
    },
    120_000,
  );

  it.each([CONTRACTS, API_CLIENT])(
    "flags import() of every forbidden module in %s",
    async (file) => {
      const source = quoted
        .map((s) => `const lazy = () => import(${s});`)
        .join("\n");
      expect(await boundaryRuleIds(source, file)).toEqual(
        all("no-restricted-syntax"),
      );
    },
    120_000,
  );

  it.each([CONTRACTS, API_CLIENT])(
    "flags import() types of every forbidden module in %s",
    async (file) => {
      const source = [
        ...quoted.map((s) => `type Lazy = typeof import(${s});`),
        ...quoted.map((s) => `type Named = import(${s}).Thing;`),
      ].join("\n");
      expect(await boundaryRuleIds(source, file)).toEqual([
        ...all("no-restricted-syntax"),
        ...all("no-restricted-syntax"),
      ]);
    },
    120_000,
  );

  it.each([CONTRACTS, API_CLIENT])(
    "flags require(), import() and import() types written as template literals in %s",
    async (file) => {
      const ticked = FORBIDDEN.map((specifier) => "`" + specifier + "`");
      const source = [
        ...ticked.map((s) => `require(${s});`),
        ...ticked.map((s) => `const lazy = () => import(${s});`),
        ...ticked.map((s) => `type Lazy = typeof import(${s});`),
      ].join("\n");
      expect(await boundaryRuleIds(source, file)).toEqual([
        ...all("no-restricted-syntax"),
        ...all("no-restricted-syntax"),
        ...all("no-restricted-syntax"),
      ]);
    },
    120_000,
  );

  it.each([CONTRACTS, API_CLIENT])(
    "still flags the declarations no-restricted-imports reads in %s",
    async (file) => {
      const source = [
        'import { Hono } from "hono";',
        'import db = require("@guia-la/db");',
        'export * from "wrangler";',
        'export { x } from "drizzle-orm";',
      ].join("\n");
      expect(await boundaryRuleIds(source, file)).toEqual(
        Array.from({ length: 4 }, () => "no-restricted-imports"),
      );
    },
    120_000,
  );

  it.each([CONTRACTS, API_CLIENT])(
    "allows other modules in every form in %s",
    async (file) => {
      const source = [
        'import { z } from "zod";',
        'const path = await import("node:path");',
        'const lazy = () => import("./helper");',
        'export { helper } from "./helper";',
        'type Dir = import("node:path").Dir;',
        'type Lazy = typeof import("./helper");',
        "require(`node:path`);",
        "const ticked = () => import(`./helper`);",
        "type Ticked = typeof import(`./helper`);",
      ].join("\n");
      expect(await boundaryRuleIds(source, file)).toEqual([]);
    },
    120_000,
  );

  it("leaves the API app free to use the framework and the data layer", async () => {
    const source = [
      'import { Hono } from "hono";',
      'require("hono");',
      'const lazy = () => import("hono");',
      'type H = import("hono").Hono;',
      "require(`hono`);",
    ].join("\n");
    expect(await boundaryRuleIds(source, API)).toEqual([]);
  }, 120_000);
});
