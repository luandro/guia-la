import { ESLint, Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import plugin from "./db-boundary.mjs";
import dbBoundary from "./db-boundary.config.mjs";

/**
 * Round 2 of the 07-2 review: config activation per extension, handlers
 * referenced by name, renamed and computed destructuring, computed keys on
 * binding-bearing objects, and handler parameter shapes in the entry.
 */

const ENTRY = "apps/api/src/index.ts";
const APP = "apps/api/src/app.ts";
const ROOT = new URL("../..", import.meta.url).pathname;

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
const flagged = (src: string, file: string) =>
  expect(lint(src, file).length).toBeGreaterThan(0);
const clean = (src: string, file: string) =>
  expect(lint(src, file)).toEqual([]);

const EXTENSIONS = ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"];
const DIRS = ["apps/api/src", "packages/foo/src"];
const PLANTED = 'import { eq } from "drizzle-orm";\n';

async function activation(eslint: ESLint) {
  for (const dir of DIRS) {
    for (const ext of EXTENSIONS) {
      const file = dir + "/planted." + ext;
      // .cjs defaults to commonjs, where an import statement is a parse error.
      const code = ext === "cjs" ? 'require("drizzle-orm");\n' : PLANTED;
      const [res] = await eslint.lintText(code, { filePath: file });
      const hit = res?.messages.find(
        (m) => m.ruleId === "db-boundary/no-raw-db",
      );
      expect(hit, file + " is not covered").toMatchObject({ line: 1 });
    }
  }
}

describe("rule activation per extension", () => {
  it("the shared config covers every extension in apps and packages", async () => {
    await activation(
      new ESLint({
        cwd: ROOT,
        overrideConfigFile: true,
        overrideConfig: [
          {
            files: ["**/*.{ts,tsx,mts,cts}"],
            languageOptions: { parser: tseslint.parser },
          },
          ...dbBoundary,
        ],
      }),
    );
  });
  it("pnpm lint:db-boundary's config covers every extension", async () => {
    await activation(
      new ESLint({
        cwd: ROOT,
        overrideConfigFile: ROOT + "eslint.db-boundary.config.mjs",
      }),
    );
  });
  it("the main eslint.config.js covers every extension", async () => {
    await activation(new ESLint({ cwd: ROOT }));
  }, 120_000);
});

describe("Worker handlers referenced by name", () => {
  const head = 'import { createRepositoryContext } from "@guia-la/db";\n';
  it("rejects a non-inline handler in the entry", () => {
    flagged(
      head +
        "async function handle(r, bindings) { return helper(bindings); }\nexport default { fetch: handle };",
      ENTRY,
    );
    flagged(
      head +
        "const fetch = async (r, bindings) => helper(bindings);\nexport default { fetch };",
      ENTRY,
    );
    flagged(head + "export default { scheduled: handlers.scheduled };", ENTRY);
  });
  it("rejects a handler reference outside the entry", () => {
    flagged(
      "async function h(r, bindings) { return helper(bindings); }\nexport default { fetch: h };",
      APP,
    );
  });
  it("still passes the inline entry", () => {
    clean(
      head +
        "export default { async fetch(request, env, ctx) { const repo = createRepositoryContext(env); return app.fetch(request, { repo }, ctx); } };",
      ENTRY,
    );
  });
});

describe("handler parameter shapes in the entry", () => {
  const head = 'import { createRepositoryContext } from "@guia-la/db";\n';
  const wrap = (
    params: string,
    body = "return createRepositoryContext(env);",
  ) =>
    head + "export default { async fetch(" + params + ") { " + body + " } };";
  const bad: Record<string, string> = {
    "rest parameter only": wrap("...args", "return helper(args[1]);"),
    "rest after the request": wrap("request, ...rest", "return helper(rest);"),
    "destructured env": wrap("request, { DB }", "return helper(DB);"),
    "destructured env with rename": wrap(
      "request, { env: e }",
      "return helper(e);",
    ),
    "defaulted env": wrap("request, env = x"),
    "destructured request": wrap("{ request }, env"),
    "arguments object": wrap("request", "return helper(arguments[1]);"),
  };
  for (const [name, code] of Object.entries(bad)) {
    it("flags " + name, () => flagged(code, ENTRY));
  }
  it("flags arguments anywhere in apps", () => {
    flagged("function f() { return arguments[1]; }", APP);
  });
  it("passes plain identifiers with env second", () => {
    clean(wrap("request, env, ctx"), ENTRY);
  });
});

describe("renamed and computed destructuring", () => {
  const apps: Record<string, string> = {
    "renamed env": "const { env: b } = c;",
    "computed env key": 'const { ["env"]: b } = c;',
    "quoted env key": "const { 'env': b } = c;",
    "template env key": "const { [`env`]: b } = c;",
    "parameter pattern": "function f({ env: e }) { return e; }",
  };
  for (const [name, code] of Object.entries(apps)) {
    it("flags " + name + " in apps", () => flagged(code, APP));
  }
  const everywhere: Record<string, string> = {
    "computed DB key": 'const { ["DB"]: d } = env;',
    "template DB key": "const { [`DB`]: d } = x;",
    "quoted DB key": "const { 'DB': d } = x;",
    "concatenated DB key": "const { ['D' + 'B']: d } = x;",
    "concatenated DB member": "const d = x['D' + 'B'];",
    "template DB member": "const d = x[`DB`];",
  };
  for (const [name, code] of Object.entries(everywhere)) {
    it("flags " + name + " outside packages/db", () => {
      flagged(code, "packages/foo/src/x.ts");
      flagged(code, APP);
      clean(code, "packages/db/src/x.ts");
    });
  }
  it("does not flag env keys outside apps", () => {
    clean("const { env: b } = c;", "packages/foo/src/x.ts");
  });
});

describe("computed keys on binding-bearing objects in apps", () => {
  const bad: Record<string, string> = {
    "c.env[k]": "const d = c.env[k];",
    "c.var[k]": "const d = c.var[k];",
    "c[k]": "const d = c[k];",
    "context[k]": "const d = context[k];",
    "bindings[k]": "const d = bindings[k];",
    "globalThis[k]": "const d = globalThis[k];",
    "self[k]": "const d = self[k];",
    "window[k]": "const d = window[k];",
    "pattern on c.var": "const { [k]: v } = c.var;",
    "Reflect.get on c": "const d = Reflect.get(c, k);",
    "Reflect.has on c.var": "const d = Reflect.has(c.var, k);",
  };
  for (const [name, code] of Object.entries(bad)) {
    it("flags " + name, () => flagged(code, APP));
  }
  const good: Record<string, string> = {
    "array index": "const a = rows[i]; const b = rows[0];",
    "map lookup": "const a = lookup[key];",
    "c.var.repo": "const repo = c.var.repo;",
    "c.get": 'const repo = c.get("repo");',
    "literal key on c.var": 'const repo = c.var["repo"];',
  };
  for (const [name, code] of Object.entries(good)) {
    it("passes " + name, () => clean(code, APP));
  }
});
