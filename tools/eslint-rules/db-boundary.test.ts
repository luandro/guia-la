import { ESLint, Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it, vi } from "vitest";

import plugin from "./db-boundary.mjs";
import dbBoundary from "./db-boundary.config.mjs";

/**
 * Contract for `db-boundary/no-raw-db` (spec 07, requirement 2). Each planted
 * violation fails outside packages/db, with file and line, and passes inside.
 */

const OUT = "apps/api/src/handler.ts";
const IN = "packages/db/src/repository.ts";

function lint(source: string, filename: string) {
  return new Linter().verify(
    source,
    [
      {
        files: ["**/*.ts"],
        languageOptions: { parser: tseslint.parser },
        plugins: { "db-boundary": plugin },
        rules: { "db-boundary/no-raw-db": "error" },
      },
    ],
    { filename },
  );
}

const VIOLATIONS: Record<string, string> = {
  "drizzle-orm import": 'import { eq } from "drizzle-orm";',
  "drizzle-orm/d1 import": 'import { drizzle } from "drizzle-orm/d1";',
  "drizzle-orm subpath import":
    'import { text } from "drizzle-orm/sqlite-core";',
  "drizzle-orm re-export": 'export * from "drizzle-orm";',
  "drizzle-orm named re-export": 'export { eq } from "drizzle-orm/d1";',
  "drizzle dynamic import": 'const m = await import("drizzle-orm/d1");',
  "drizzle require": 'const m = require("drizzle-orm");',
  "D1Database type": "let db: D1Database;",
  "D1Database type import":
    'import type { D1Database } from "@cloudflare/workers-types";',
  "env.DB": "const db = env.DB;",
  'env["DB"]': 'const db = env["DB"];',
  "optional env?.DB": "const db = env?.DB;",
  "c.env.DB": "const q = c.env.DB.prepare('x');",
  "const { DB } = env": "const { DB } = env;",
  "parameter destructuring { DB }": "function f({ DB }) { return DB; }",
  "env passed to a helper": "helper(env);",
  "c.env passed to a helper": "helper(c.env);",
  "env passed to a constructor": "new Thing(env);",
  "env spread into a helper": "helper({ ...env });",
  "env in an object passed to a helper": "helper({ env });",
  "re-export from a db subpath":
    'export { x } from "@guia-la/db/src/repository";',
  "re-export all from a db subpath": 'export * from "@guia-la/db/src/schema";',
  "package subpath import": 'import x from "@guia-la/db/src/repository";',
  "package drizzle dir import":
    'import x from "@guia-la/db/drizzle/0000_init.sql";',
  "relative path into db src":
    'import x from "../../../packages/db/src/repository";',
  "dynamic import of a db subpath":
    'const m = await import("@guia-la/db/src/x");',
  "as DestinationId": 'const id = "x" as DestinationId;',
  "<DestinationId> assertion": 'const id = <DestinationId>"x";',
  "as unknown as DestinationId": "const id = {} as unknown as DestinationId;",
  "test-support from source":
    'import { seedRows } from "@guia-la/db/test-support";',
  "test-migrate from source":
    'import { applyMigrations } from "@guia-la/db/test-migrate";',
  "testing/d1 from source":
    'import { createTestD1 } from "@guia-la/testing/d1";',
};

const CLEAN: Record<string, string> = {
  "repository entry points":
    'import { forDestination, resolveDestination } from "@guia-la/db";',
  "similar names": "const DBX = 1; const o = { DB_NAME: 1 }; type D1Like = {};",
  "unrelated import": 'import { z } from "zod";',
  "type annotation of another name": "const id: DestinationIdLike = x;",
};

describe("outside packages/db", () => {
  for (const [name, code] of Object.entries(VIOLATIONS)) {
    it("flags " + name + " with its line", () => {
      const messages = lint("// line 1\n// line 2\n" + code, OUT);
      expect(messages.length).toBeGreaterThan(0);
      expect(messages[0]).toMatchObject({
        ruleId: "db-boundary/no-raw-db",
        severity: 2,
        line: 3,
      });
    });
  }
  for (const [name, code] of Object.entries(CLEAN)) {
    it("passes " + name, () => {
      expect(lint(code, OUT)).toEqual([]);
    });
  }
  it("allows test-only subpaths in test files", () => {
    const code = [
      'import { seedRows } from "@guia-la/db/test-support";',
      'import { applyMigrations } from "@guia-la/db/test-migrate";',
      'import { createTestD1 } from "@guia-la/testing/d1";',
    ].join("\n");
    expect(lint(code, "apps/api/test/tenancy/x.test.ts")).toEqual([]);
    expect(lint(code, "apps/api/src/x.spec.ts")).toEqual([]);
    expect(lint(code, "apps/api/test/helpers.ts").length).toBeGreaterThan(0);
  });
  it("still flags drizzle in a test file", () => {
    expect(
      lint('import { eq } from "drizzle-orm";', "apps/api/src/x.test.ts"),
    ).not.toEqual([]);
  });
});

describe("option checkEnv: false", () => {
  const lintOpt = (code: string) =>
    new Linter().verify(
      code,
      [
        {
          files: ["**/*.ts"],
          languageOptions: { parser: tseslint.parser },
          plugins: { "db-boundary": plugin },
          rules: { "db-boundary/no-raw-db": ["error", { checkEnv: false }] },
        },
      ],
      { filename: "apps/app/app.config.ts" },
    );
  it("allows passing env but still flags env.DB and drizzle", () => {
    expect(lintOpt("helper(env);")).toEqual([]);
    expect(lintOpt("const d = env.DB;")).not.toEqual([]);
    expect(lintOpt('import "drizzle-orm";')).not.toEqual([]);
  });
});

describe("inside packages/db", () => {
  for (const [name, code] of Object.entries(VIOLATIONS)) {
    it("does not flag " + name, () => {
      expect(lint(code, IN)).toEqual([]);
    });
  }
});

describe("import() types", () => {
  it("reads each module specifier without a deprecated node property", () => {
    // One DeprecationWarning per import() type node means the rule reads the
    // deprecated `argument` property instead of `source`.
    const warnings = vi.spyOn(process, "emitWarning");
    const what = (code: string) => lint(code, OUT).map((m) => m.message);
    try {
      expect(what('type Lazy = typeof import("@guia-la/db/src/x");')).toEqual([
        expect.stringContaining("a packages/db subpath"),
      ]);
      expect(what("type Lazy = typeof import(`@guia-la/db/src/x`);")).toEqual([
        expect.stringContaining("a packages/db subpath"),
      ]);
      expect(what('type Lazy = typeof import("drizzle-orm");')).toEqual([
        expect.stringContaining("importing drizzle-orm"),
      ]);
      expect(what('type Lazy = typeof import("zod");')).toEqual([]);
      expect(
        what('const id = "x" as import("@guia-la/db").DestinationId;'),
      ).toEqual([expect.stringContaining("casting to DestinationId")]);
      expect(warnings).not.toHaveBeenCalled();
    } finally {
      warnings.mockRestore();
    }
  });
});

describe("wiring", () => {
  it("a planted violation fails the shared config with file and line", async () => {
    const eslint = new ESLint({
      cwd: new URL("../..", import.meta.url).pathname,
      overrideConfigFile: true,
      overrideConfig: [
        { files: ["**/*.ts"], languageOptions: { parser: tseslint.parser } },
        ...dbBoundary,
      ],
    });
    const [res] = await eslint.lintText(
      '// planted\nimport { eq } from "drizzle-orm";\n',
      { filePath: "apps/api/src/planted.ts" },
    );
    expect(res?.filePath).toMatch(/apps\/api\/src\/planted\.ts$/);
    expect(res?.messages[0]).toMatchObject({
      ruleId: "db-boundary/no-raw-db",
      line: 2,
    });
    const [ok] = await eslint.lintText('import { eq } from "drizzle-orm";\n', {
      filePath: "packages/testing/src/x.ts",
    });
    expect(ok?.messages).toEqual([]);
  });
});
