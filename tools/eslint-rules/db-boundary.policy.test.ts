import { readFileSync } from "node:fs";

import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import plugin from "./db-boundary.mjs";

/**
 * Structural policy of `db-boundary/no-raw-db` (07-2 review): resolved
 * paths anchored at packages/db, a strict env policy for apps/**, dynamic
 * specifiers, cast forms and test-only code. The rule is deliberately
 * over-strict: it prefers a false positive to a missed route to the binding.
 */

const ENTRY = "apps/api/src/index.ts";
const APP = "apps/api/src/app.ts";

function lint(source: string, filename: string, options: object[] = []) {
  return new Linter().verify(
    source,
    [
      {
        files: ["**/*.ts"],
        languageOptions: { parser: tseslint.parser },
        plugins: { "db-boundary": plugin },
        rules: { "db-boundary/no-raw-db": ["error", ...options] },
      },
    ],
    { filename },
  );
}
const flagged = (src: string, file: string) =>
  expect(lint(src, file).length).toBeGreaterThan(0);

describe("anchored path logic", () => {
  it("a nested packages/db directory is not inside packages/db", () => {
    flagged(
      'import { eq } from "drizzle-orm";',
      "apps/api/src/packages/db/evil.ts",
    );
    flagged("const d = env.DB;", "apps/api/src/packages/db/evil.ts");
  });
  it("the real packages/db is inside", () => {
    expect(
      lint('import { eq } from "drizzle-orm";', "packages/db/src/x.ts"),
    ).toEqual([]);
  });
  it("resolves relative specifiers against the importing file", () => {
    flagged(
      'import x from "../../db/src/repository";',
      "packages/foo/src/a.ts",
    );
    flagged(
      'import x from "../../../packages/db/src/repository";',
      "apps/api/src/a.ts",
    );
    flagged(
      'export * from "../../../packages/db/src/schema";',
      "apps/api/src/a.ts",
    );
    expect(lint('import x from "./db/src/y";', "apps/api/src/a.ts")).toEqual(
      [],
    );
    expect(
      lint('import x from "../packages/db/src/y";', "apps/api/src/a.ts"),
    ).toEqual([]);
  });
  it("rejects a db subpath that package.json does not export", () => {
    flagged('import x from "@guia-la/db/src/repository";', "apps/api/src/a.ts");
    flagged('import x from "@guia-la/db/anything";', "apps/api/src/a.ts");
    flagged('import x from "@guia-la/db/test-support";', "apps/api/src/a.ts");
    expect(
      lint(
        'import x from "@guia-la/db/test-support";',
        "apps/api/src/a.test.ts",
      ),
    ).toEqual([]);
  });
});

describe("env policy in apps/**", () => {
  const entry = [
    'import { createRepositoryContext } from "@guia-la/db";',
    "export default {",
    "  async fetch(request, env) {",
    "    const repo = createRepositoryContext(env);",
    "    return app.fetch(request, { repo });",
    "  },",
    "};",
  ].join("\n");
  it("passes the Worker entry that hands env only to createRepositoryContext", () => {
    expect(lint(entry, ENTRY)).toEqual([]);
  });
  it("flags the same code in any other file", () => {
    flagged(entry, APP);
  });
  const evasions: Record<string, string> = {
    "alias through c.env": "const e = c.env; helper(e);",
    "Reflect.get on an alias": "Reflect.get(e, 'DB');",
    "concatenated key": "const d = env['D' + 'B'];",
    "variable key": "const d = env[k];",
    "returning c.env": "function f(c) { return c.env; }",
    "globalThis stash": "globalThis.e = c.env;",
    "Object.assign copy": "const copy = Object.assign({}, env);",
    "env alias": "const e = env;",
    "destructured env": "const { env } = c;",
    "Bindings type": "type B = Bindings;",
    "Env type": "let e: Env;",
    "Hono Bindings generic": "const app = new Hono<{ Bindings: Foo }>();",
    "handler outside the entry":
      "export default { async fetch(req, bindings) { return bindings; } };",
  };
  for (const [name, code] of Object.entries(evasions)) {
    it("flags " + name, () => flagged(code, APP));
  }
  const entryEvasions: Record<string, string> = {
    "shadowed local createRepositoryContext":
      "function createRepositoryContext(x) { return x; }\nexport default { fetch(r, env) { return createRepositoryContext(env); } };",
    "createRepositoryContext imported from elsewhere":
      'import { createRepositoryContext } from "./fake";\nexport default { fetch(r, env) { return createRepositoryContext(env); } };',
    "env passed to another function":
      'import { createRepositoryContext } from "@guia-la/db";\nexport default { fetch(r, env) { helper(env); return createRepositoryContext(env); } };',
    "env aliased in the entry":
      'import { createRepositoryContext } from "@guia-la/db";\nexport default { fetch(r, env) { const e = env; return createRepositoryContext(e); } };',
    "c.env in the entry":
      'import { createRepositoryContext } from "@guia-la/db";\nexport default { fetch(r, c) { return createRepositoryContext(c.env); } };',
    "env param under another name":
      'import { createRepositoryContext } from "@guia-la/db";\nexport default { fetch(r, bindings) { helper(bindings); return createRepositoryContext(bindings); } };',
    "env.DB in the entry":
      'import { createRepositoryContext } from "@guia-la/db";\nexport default { fetch(r, env) { return env.DB; } };',
  };
  for (const [name, code] of Object.entries(entryEvasions)) {
    it("flags in the entry: " + name, () => flagged(code, ENTRY));
  }
  it("accepts an aliased import of the real createRepositoryContext", () => {
    const code =
      'import { createRepositoryContext as make } from "@guia-la/db";\nexport default { fetch(r, env) { return make(env); } };';
    expect(lint(code, ENTRY)).toEqual([]);
  });
  it("apps/app (checkEnv: false) keeps only the non-env checks", () => {
    expect(
      lint("helper(process.env); const x = c.env;", "apps/app/app.config.ts", [
        { checkEnv: false },
      ]),
    ).toEqual([]);
  });
  it("outside apps, other bindings on env are fine", () => {
    expect(
      lint("const k = env.KV; const { KV } = env;", "packages/foo/src/x.ts"),
    ).toEqual([]);
  });
  it("outside apps, a shadowed createRepositoryContext does not excuse env", () => {
    flagged(
      "function createRepositoryContext(x) {}\ncreateRepositoryContext(env);",
      "packages/foo/src/x.ts",
    );
  });
});

describe("readAccessConfig, the second allowed factory (07-5)", () => {
  const READER = 'import { readAccessConfig } from "./auth/access-config";\n';
  const entry =
    READER +
    "export default { async fetch(request, env) { const auth = readAccessConfig(env); return app.fetch(request, { auth }); } };";
  it("passes the allowed form in the entry", () => {
    expect(lint(entry, ENTRY)).toEqual([]);
  });
  it("accepts an aliased import of the real reader", () => {
    expect(
      lint(
        'import { readAccessConfig as access } from "./auth/access-config";\nexport default { async fetch(request, env) { return access(env); } };',
        ENTRY,
      ),
    ).toEqual([]);
  });
  it("flags the allowed form in any other file", () => {
    flagged(entry, APP);
    flagged(entry, "apps/api/src/auth/access-config.ts");
    flagged(entry, "packages/foo/src/x.ts");
  });
  const bad: Record<string, string> = {
    "the same name imported from another module":
      'import { readAccessConfig } from "./auth/other";\nexport default { async fetch(request, env) { return readAccessConfig(env); } };',
    "the same name imported from a package":
      'import { readAccessConfig } from "@guia-la/auth";\nexport default { async fetch(request, env) { return readAccessConfig(env); } };',
    "a shadowed local readAccessConfig":
      "function readAccessConfig(x) { return x; }\nexport default { async fetch(request, env) { return readAccessConfig(env); } };",
    "a default import under that name":
      'import readAccessConfig from "./auth/access-config";\nexport default { async fetch(request, env) { return readAccessConfig(env); } };',
    "another export of the same module":
      READER +
      'import { anythingElse } from "./auth/access-config";\nexport default { async fetch(request, env) { return anythingElse(env); } };',
    "createRepositoryContext imported from the access module":
      'import { createRepositoryContext } from "./auth/access-config";\nexport default { async fetch(request, env) { return createRepositoryContext(env); } };',
    "env.ACCESS_AUD":
      READER +
      "export default { async fetch(request, env) { return env.ACCESS_AUD; } };",
    "env.ACCESS_TEAM_DOMAIN":
      READER +
      "export default { async fetch(request, env) { return env.ACCESS_TEAM_DOMAIN; } };",
    "env.DB":
      READER +
      "export default { async fetch(request, env) { return env.DB; } };",
    "env passed on with the result":
      READER +
      "export default { async fetch(request, env) { const auth = readAccessConfig(env); helper(env); return auth; } };",
    "a second argument":
      READER +
      "export default { async fetch(request, env) { return readAccessConfig(env, 1); } };",
    "env wrapped in an object":
      READER +
      "export default { async fetch(request, env) { return readAccessConfig({ env }); } };",
    "env aliased first":
      READER +
      "export default { async fetch(request, env) { const e = env; return readAccessConfig(e); } };",
    "env through a conditional":
      READER +
      "export default { async fetch(request, env) { return readAccessConfig(flag ? env : {}); } };",
    "c.env":
      READER +
      "export default { async fetch(request, c) { return readAccessConfig(c.env); } };",
    "an env parameter under another name":
      READER +
      "export default { async fetch(request, bindings) { return readAccessConfig(bindings); } };",
  };
  for (const [name, code] of Object.entries(bad)) {
    it("flags in the entry: " + name, () => flagged(code, ENTRY));
  }
  it("the committed entry hands env to the two factories and to nothing else", () => {
    const source = readFileSync(
      new URL("../../apps/api/src/index.ts", import.meta.url),
      "utf8",
    );
    expect(source).toContain('from "@guia-la/db"');
    expect(source).toContain(
      'import { readAccessConfig } from "./auth/access-config";',
    );
    expect(source).toContain("createRepositoryContext(env)");
    expect(source).toContain("readAccessConfig(env)");
    expect(lint(source, ENTRY)).toEqual([]);
  });
});

describe("dynamic specifiers", () => {
  it("flags non-literal import() and require() in non-test source", () => {
    flagged("const m = await import(name);", APP);
    flagged("const m = require(name);", APP);
    flagged("const m = await import(`./x/${n}`);", APP);
  });
  it("allows them in a test file, but never for drizzle", () => {
    expect(
      lint("const m = await import(name);", "apps/api/src/a.test.ts"),
    ).toEqual([]);
    flagged(
      "const m = await import(`drizzle-orm/${n}`);",
      "apps/api/src/a.test.ts",
    );
    flagged(
      'const m = await import("drizzle-orm" + x);',
      "apps/api/src/a.test.ts",
    );
    flagged("const m = require(`drizzle-orm${x}`);", "apps/api/src/a.test.ts");
  });
});

describe("DestinationId forgery forms", () => {
  const forms: Record<string, string> = {
    "generic cast function": "const id = cast<DestinationId>(y);",
    "new with type argument": "const id = new Box<DestinationId>(y);",
    "import-type qualifier":
      "const id = y as import('@guia-la/db').DestinationId;",
    "array cast": "const ids = y as DestinationId[];",
    "nested generic cast": "const ids = y as Map<string, DestinationId>;",
  };
  for (const [name, code] of Object.entries(forms)) {
    it("flags " + name, () => flagged(code, APP));
  }
  it("allows DestinationId as an annotation", () => {
    expect(
      lint(
        "function f(id: DestinationId): Promise<DestinationId[]> { return g(id); }",
        APP,
      ),
    ).toEqual([]);
  });
});

describe("test-only code stays out of production", () => {
  it("flags a production file importing a test helper or test file", () => {
    flagged('import { seedAB } from "./ab-fixture.test-helper";', APP);
    flagged('import { x } from "./helpers.test";', APP);
    flagged('import { x } from "../test/shared.spec";', APP);
  });
  it("a test file may import test helpers", () => {
    expect(
      lint(
        'import { seedAB } from "./ab-fixture.test-helper";',
        "apps/api/src/a.test.ts",
      ),
    ).toEqual([]);
  });
  it("flags export-from of test-support in any file, test files included", () => {
    flagged(
      'export { seedRows } from "@guia-la/db/test-support";',
      "apps/api/src/a.test.ts",
    );
    flagged(
      'export * from "@guia-la/db/test-support";',
      "apps/api/src/seed.test-helper.ts",
    );
    flagged(
      'export * from "@guia-la/db/test-migrate";',
      "apps/api/test/helpers.test.ts",
    );
  });
});

describe("the plan bindings in the entry (07-14)", () => {
  const entry = (body: string) =>
    "export default { async fetch(request, env) { " + body + " } };";

  it("passes fixed reads of CF_PLAN and RATE_LIMITER in the entry", () => {
    expect(
      lint(
        entry(
          "const plan = readPlan(env.CF_PLAN); const limiter = env.RATE_LIMITER; return app.fetch(request, { plan, limiter });",
        ),
        ENTRY,
      ),
    ).toEqual([]);
  });

  it("passes the binding handed to createApp, never the whole env", () => {
    expect(
      lint(
        entry("return app.fetch(request, { rateLimiter: env.RATE_LIMITER });"),
        ENTRY,
      ),
    ).toEqual([]);
  });

  it("allows reads only: assignment, update and deletion are flagged", () => {
    for (const code of [
      'env.CF_PLAN = "paid";',
      'env.CF_PLAN += "-x";',
      "env.CF_PLAN++;",
      "--env.RATE_LIMITER;",
      "delete env.CF_PLAN;",
      "delete env.RATE_LIMITER;",
      "for (env.CF_PLAN of []) {}",
      "({ CF_PLAN: env.CF_PLAN } = {});",
      "[env.RATE_LIMITER] = [];",
      '[env.CF_PLAN = "x"] = [];',
    ]) {
      flagged(entry(code), ENTRY);
    }
  });

  it("a destructuring default is a read, not a write", () => {
    for (const code of [
      "let y = {}; ({ a = env.CF_PLAN } = y); return a;",
      "let y = {}; ({ a = env.RATE_LIMITER } = y); return a;",
      "function f(x = env.CF_PLAN) { return x; } return f();",
    ]) {
      expect(lint(entry(code), ENTRY)).toEqual([]);
    }
  });

  it("flags a write through a member chain rooted at an allowed binding", () => {
    for (const code of [
      "env.RATE_LIMITER.limit = () => {};",
      "env.RATE_LIMITER.limit++;",
      'env.CF_PLAN["value"] = 1;',
      "delete env.RATE_LIMITER.limit;",
    ]) {
      flagged(entry(code), ENTRY);
    }
  });

  it("flags the fixed reads in any other app file", () => {
    flagged(entry("return env.CF_PLAN;"), APP);
    flagged(entry("return env.RATE_LIMITER;"), "apps/api/src/routes/v1/x.ts");
  });

  it("keeps every other binding and indirect read flagged in the entry", () => {
    for (const code of [
      "return env.ACCESS_AUD;",
      "return env.ACCESS_TEAM_DOMAIN;",
      "return env.DB;",
      'return env["CF_PLAN"];',
      "const e = env; return e.CF_PLAN;",
      "return { ...env };",
    ]) {
      flagged(entry(code), ENTRY);
    }
  });
});
