import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

import plugin from "./db-boundary.mjs";

/**
 * Round 3 of the 07-2 review: the entry's default export must be an object of
 * inline handlers, wrapped handler references, and Reflect lookups through
 * computed method names or the literal keys env, var and DB.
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

describe("the entry's default export is an object of inline handlers", () => {
  const head = 'import { createRepositoryContext } from "@guia-la/db";\n';
  const bad: Record<string, string> = {
    "export default app": "export default app;",
    "spread of app": "export default { ...app };",
    "as any": "export default { fetch: app.fetch as any };",
    "non-null": "export default { fetch: app.fetch! };",
    "type assertion": "export default { fetch: <any>app.fetch };",
    satisfies: "export default { fetch: app.fetch satisfies X };",
    "sequence expression": "export default { fetch: (0, app.fetch) };",
    "conditional (consequent)": "export default { fetch: x ? app.fetch : y };",
    "conditional (inline and reference)":
      "export default { fetch: x ? async (r, env) => 1 : app.fetch };",
    "computed key": 'const k = "fetch";\nexport default { [k]: app.fetch };',
    "computed literal key": 'export default { ["fetch"]: app.fetch };',
    "named default export": "export { app as default };",
    "non-handler member": "export default { fetch(r, env) {}, helper: app };",
  };
  for (const [name, code] of Object.entries(bad)) {
    it("flags " + name, () => flagged(head + code, ENTRY));
  }
  it("flags a wrapped handler reference outside the entry", () => {
    flagged("export default { fetch: app.fetch as any };", APP);
    flagged("export default { scheduled: x ? h : g };", APP);
  });
  it("still passes the inline entry, with or without a type wrapper", () => {
    const body =
      "async fetch(request, env, ctx) { const repo = createRepositoryContext(env); return app.fetch(request, { repo }, ctx); }";
    clean(head + "export default { " + body + " };", ENTRY);
    clean(head + "export default { " + body + " } satisfies Handler;", ENTRY);
  });
});

describe("Reflect lookups on objects that carry bindings", () => {
  const bad: Record<string, string> = {
    "literal env key": 'Reflect.get(c, "env");',
    "literal var key": 'Reflect.get(c, "var");',
    "template env key": "Reflect.get(c, `env`);",
    "literal env key with has": 'Reflect.has(c, "env");',
    "computed method name": 'Reflect["get"](c, k);',
    "dynamic method name": "Reflect[m](c, k);",
    "computed method name, literal env": 'Reflect["get"](c, "env");',
  };
  for (const [name, code] of Object.entries(bad)) {
    it("flags " + name, () => flagged(code, APP));
  }
  it("passes an ordinary literal key", () => {
    clean('Reflect.get(c, "user");', APP);
  });
});
