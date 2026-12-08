import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import plugin from "./db-boundary.mjs";

/**
 * Round 4 of the 07-2 review: every way an object literal member can yield a
 * Worker handler. A getter or setter hides the handler behind an accessor the
 * runtime reads, so only plain "init" members count.
 */

const ENTRY = "apps/api/src/index.ts";
const APP = "apps/api/src/app.ts";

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

describe("default-export member kinds in the entry", () => {
  const head = 'import { createRepositoryContext } from "@guia-la/db";\n';
  const bad: Record<string, string> = {
    getter: "export default { get fetch() { return app.fetch; } };",
    "getter returning an inline handler":
      "export default { get fetch() { return async (r, env) => 1; } };",
    setter: "export default { set fetch(v) {} };",
    "getter beside a method": "export default { get queue() { return q; } };",
    spread: "export default { ...app };",
    "spread of a literal": "export default { ...{ fetch: app.fetch } };",
    shorthand: "const fetch = app.fetch;\nexport default { fetch };",
    "reference by name": "export default { fetch: app.fetch };",
    "computed key": 'const k = "fetch";\nexport default { [k]: app.fetch };',
    "computed method": 'export default { ["fetch"](r, env) { return 1; } };',
    "computed getter":
      'export default { get ["fetch"]() { return app.fetch; } };',
    "arrow with rest": "export default { fetch: (r, ...rest) => 1 };",
    "method with destructured env": "export default { fetch(r, { DB }) {} };",
    "method with env renamed": "export default { fetch(r, bindings) {} };",
  };
  for (const [name, code] of Object.entries(bad)) {
    it("flags " + name, () => flagged(head + code, ENTRY));
  }
  const good: Record<string, string> = {
    method:
      "export default { async fetch(request, env, ctx) { const repo = createRepositoryContext(env); return app.fetch(request, { repo }, ctx); } };",
    arrow:
      "export default { fetch: async (request, env, ctx) => app.fetch(request, { repo: createRepositoryContext(env) }, ctx) };",
    "function expression":
      "export default { fetch: async function (request, env, ctx) { return app.fetch(request, { repo: createRepositoryContext(env) }, ctx); } };",
  };
  for (const [name, code] of Object.entries(good)) {
    it("passes " + name, () => clean(head + code, ENTRY));
  }
});

describe("handler accessors outside the entry", () => {
  it("flags a getter or setter named like a handler", () => {
    flagged("const h = { get fetch() { return app.fetch; } };", APP);
    flagged("const h = { set scheduled(v) {} };", APP);
  });
  it("flags a class accessor named like a handler", () => {
    flagged("class A { get fetch() { return app.fetch; } }", APP);
  });
});
