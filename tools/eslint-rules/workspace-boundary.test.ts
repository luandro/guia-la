import { ESLint, Linter } from "eslint";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import tseslint from "typescript-eslint";
import { beforeAll, describe, expect, it } from "vitest";

import plugin from "./workspace-boundary.mjs";

/**
 * Contract for `workspace/boundary`: a package imports only what its own
 * manifest declares (plus itself, Node built-ins and local files), and an app
 * never reaches a package's src directory. Paths are real importer paths,
 * relative to the repo root the tests run from.
 */

const CORE = "packages/core/src/sample.ts";
const CORE_TEST = "packages/core/src/sample.test.ts";
const UI = "packages/ui/src/sample.ts";
const DB = "packages/db/src/migrate.ts";
const TESTING = "packages/testing/src/sample.ts";
const TESTING_REGRESSION =
  "packages/testing/regressions/legacy-60-spinner.test.ts";
const APP = "apps/app/src/sample.ts";
const ROOT = resolve(import.meta.dirname, "../..");
const HIT_SLOP = join(ROOT, "packages/ui/src/components/hitSlop.ts");
const HIT_SLOP_URL = pathToFileURL(HIT_SLOP).href;

/**
 * The same traversal from apps/app/src into packages/ui/src/components/hitSlop,
 * spelled four ways per specifier kind. Every spelling must produce the same
 * diagnostic: the normalizer is the single place that folds them.
 */
const TRAVERSALS = [
  {
    kind: "relative",
    slash: "../../../packages/ui/src/components/hitSlop.ts",
    backslash: "..\\..\\..\\packages\\ui\\src\\components\\hitSlop.ts",
    mixed: "..\\../..\\packages/ui\\src/components/hitSlop.ts",
    encoded: "./%2e%2e/../../packages/ui/src/components/hitSlop.ts",
  },
  {
    kind: "@/ alias",
    slash: "@/../../../packages/ui/src/components/hitSlop.ts",
    backslash: "@/..\\..\\..\\packages\\ui\\src\\components\\hitSlop.ts",
    mixed: "@/..\\../..\\packages/ui\\src/components/hitSlop.ts",
    encoded: "@/%2e%2e/%2e%2e/%2e%2e/packages/ui/src/components/hitSlop.ts",
  },
  {
    kind: "@/assets/ alias",
    slash: "@/assets/../../../packages/ui/src/components/hitSlop.ts",
    backslash: "@/assets/..\\..\\..\\packages\\ui\\src\\components\\hitSlop.ts",
    mixed: "@/assets/..\\../..\\packages/ui\\src/components/hitSlop.ts",
    encoded:
      "@/assets/%2e%2e/%2e%2e/%2e%2e/packages/ui/src/components/hitSlop.ts",
  },
  {
    kind: "file: URL",
    slash: HIT_SLOP_URL,
    backslash: HIT_SLOP_URL.replaceAll("/", "\\"),
    mixed: HIT_SLOP_URL.replace("packages/ui", "packages\\ui"),
    encoded: HIT_SLOP_URL.replace("hitSlop.ts", "%68itSlop.ts"),
  },
];

function lint(source: string, filename: string, cwd?: string) {
  return new Linter(cwd ? { cwd } : {}).verify(
    source,
    [
      {
        files: ["**/*.ts"],
        languageOptions: { parser: tseslint.parser },
        plugins: { workspace: plugin },
        rules: { "workspace/boundary": "error" },
      },
    ],
    { filename },
  );
}

/** Exactly one boundary error, naming both the importer and the target. */
function expectOne(source: string, filename: string, target: string) {
  const messages = lint(source, filename);
  expect(messages).toHaveLength(1);
  expect(messages[0]).toMatchObject({
    ruleId: "workspace/boundary",
    severity: 2,
  });
  expect(messages[0].message).toContain(filename);
  expect(messages[0].message).toContain(target);
}

function expectClean(source: string, filename: string) {
  expect(lint(source, filename)).toEqual([]);
}

/**
 * Every module-reference syntax the shared reader must cover. The template
 * form is exercised only where the grammar accepts one: import and export
 * declarations and import-equals take a string literal only.
 */
const SYNTAXES: Record<string, [literal: string, template?: string]> = {
  "static import": ['import { Button } from "@guia-la/ui";'],
  "type import": ['import type { Button } from "@guia-la/ui";'],
  "named re-export": ['export { Button } from "@guia-la/ui";'],
  "star re-export": ['export * from "@guia-la/ui";'],
  "import-equals": ['import ui = require("@guia-la/ui");'],
  require: [
    'const ui = require("@guia-la/ui");',
    "const ui = require(`@guia-la/ui`);",
  ],
  "dynamic import": [
    'const ui = import("@guia-la/ui");',
    "const ui = import(`@guia-la/ui`);",
  ],
  "import type query": [
    'type Ui = typeof import("@guia-la/ui");',
    "type Ui = typeof import(`@guia-la/ui`);",
  ],
  "import type qualifier": [
    'type Ui = import("@guia-la/ui").Button;',
    "type Ui = import(`@guia-la/ui`).Button;",
  ],
};

/**
 * The TypeScript wrappers a specifier literal may sit in. Each adds a type,
 * not a runtime value, so the literal is still the whole specifier.
 */
const WRAPPERS: Record<string, (literal: string) => string> = {
  "as assertion": (literal) => `${literal} as string`,
  "satisfies expression": (literal) => `${literal} satisfies string`,
  "non-null assertion": (literal) => `${literal}!`,
  "angle-bracket assertion": (literal) => `<string>${literal}`,
};

describe("checks dependencies against the importer", () => {
  it("rejects an undeclared sibling package", () => {
    expectOne('import { Button } from "@guia-la/ui";', CORE, "@guia-la/ui");
  });

  it("rejects an undeclared external package", () => {
    expectOne('import leftPad from "left-pad";', CORE, "left-pad");
  });

  it("rejects an undeclared scoped package by its root", () => {
    expectOne(
      'import { thing } from "@scope/pkg/sub";',
      CORE,
      "@scope/pkg/sub",
    );
  });

  it("rejects a sibling-relative shortcut into another package", () => {
    expectOne(
      'import { Button } from "../../ui/src/components/Button";',
      CORE,
      "../../ui/src/components/Button",
    );
  });

  it("treats backslash and slash relative specifiers the same in a package", () => {
    const slash = "../../ui/src/components/Button";
    const backslash = "..\\..\\ui\\src\\components\\Button";
    expectOne(`export { x } from ${JSON.stringify(slash)};`, CORE, slash);
    expectOne(
      `export { x } from ${JSON.stringify(backslash)};`,
      CORE,
      backslash,
    );
  });

  it("allows a test to import its own package directory", () => {
    // `..` from packages/core/src is packages/core itself: the directory
    // owns its own manifest, so it is not another package's source.
    expectClean('import core from "..";', CORE_TEST);
  });

  it("rejects a test importing a sibling package directory", () => {
    expectOne('import ui from "../../ui";', CORE_TEST, "../../ui");
  });

  it("rejects an encoded relative sibling import in a package", () => {
    const spec = "./%2e%2e/../ui/src/components/Button";
    expectOne(
      `export { x } from ${JSON.stringify(spec)};`,
      "packages/core/src/index.ts",
      spec,
    );
  });

  it("keeps an encoded non-traversal local import in the same package clean", () => {
    expectClean('export { x } from "./%2e/sample";', CORE);
  });

  it("rejects a declared workspace package deep src import by name", () => {
    expectOne(
      'import { Button } from "@guia-la/ui/src/components/hitSlop";',
      TESTING,
      "@guia-la/ui/src/components/hitSlop",
    );
  });

  it("rejects a declared workspace package src import spelled with dot segments", () => {
    // The subpath of a bare specifier is path text: a "." or an empty
    // segment spells the same file as none at all.
    for (const spec of [
      "@guia-la/ui/./src/components/hitSlop",
      "@guia-la/ui//src/components/hitSlop",
    ]) {
      expectOne(`import { Button } from "${spec}";`, TESTING, spec);
    }
  });

  it("allows a declared workspace package root import by name", () => {
    expectClean('import { Button } from "@guia-la/ui";', TESTING);
  });

  it("rejects a conclusive deep import template prefix in a package", () => {
    expectOne(
      "const ui = import(`@guia-la/ui/src/components/${name}`);",
      CORE,
      "@guia-la/ui/src/components/",
    );
  });

  it("rejects a conclusive node_modules traversal template prefix in a package test", () => {
    expectOne(
      "const ui = import(`@/../../../node_modules/${name}`);",
      TESTING_REGRESSION,
      "@/../../../node_modules/",
    );
  });

  it("leaves an incomplete package src prefix with an open segment unchecked", () => {
    expectClean("const ui = import(`@guia-la/ui/src${suffix}`);", CORE);
    expectClean("const ui = import(`@guia-la/ui/src${suffix}`);", TESTING);
  });

  it("rejects a package src prefix with a confirmed segment boundary", () => {
    expectOne(
      "const ui = import(`@guia-la/ui/src/${suffix}`);",
      CORE,
      "@guia-la/ui/src/",
    );
  });

  it("rejects package test alias traversal into another package", () => {
    expectOne(
      'export { x } from "@/../../../packages/ui/src/index";',
      TESTING_REGRESSION,
      "@/../../../packages/ui/src/index",
    );
  });

  it("rejects a doubled-slash alias traversal into another package", () => {
    const spec = "@//../../../packages/ui/src/index";
    expectOne(
      `export { x } from ${JSON.stringify(spec)};`,
      TESTING_REGRESSION,
      spec,
    );
  });

  it("rejects a relative symlink shortcut into another package", () => {
    expectOne(
      'export { x } from "../node_modules/@guia-la/ui/src/index";',
      TESTING,
      "../node_modules/@guia-la/ui/src/index",
    );
  });

  it("rejects a direct node_modules import in package code", () => {
    expectOne(
      'export { parse } from "../../../node_modules/yaml/dist/index.js";',
      CORE,
      "../../../node_modules/yaml/dist/index.js",
    );
  });

  it("rejects a direct node_modules import through the test alias", () => {
    expectOne(
      'export { parse } from "@/../../../node_modules/yaml/dist/index.js";',
      TESTING_REGRESSION,
      "@/../../../node_modules/yaml/dist/index.js",
    );
  });

  it("rejects root dependencies when the package manifest is missing", () => {
    expectOne(
      'import { parse } from "yaml";',
      "packages/no-manifest/src/sample.ts",
      "yaml",
    );
  });

  it("rejects test tooling when the package manifest is missing", () => {
    expectOne(
      'import { describe } from "vitest";',
      "packages/no-manifest/src/sample.test.ts",
      "vitest",
    );
  });

  it("rejects production vitest in core", () => {
    expectOne('import { describe } from "vitest";', CORE, "vitest");
  });

  it("rejects a root-only dependency in a test file", () => {
    // Every package manifest declares typescript, so it is not root-only;
    // yaml is declared only at the root and must never be inherited.
    expectOne('import { parse } from "yaml";', CORE_TEST, "yaml");
  });

  for (const [name, [literal, template]] of Object.entries(SYNTAXES)) {
    it("reports one error for " + name, () => {
      expectOne(literal, CORE, "@guia-la/ui");
    });
    if (template) {
      it("reports one error for " + name + " as a template literal", () => {
        expectOne(template, CORE, "@guia-la/ui");
      });
    }
  }

  it("treats a file URL and its absolute path the same in a package", () => {
    const abs = join(ROOT, "packages/core/src/index.ts");
    const url = pathToFileURL(abs).href;
    expectClean(`export { x } from ${JSON.stringify(abs)};`, CORE);
    expectClean(`export { x } from ${JSON.stringify(url)};`, CORE);
  });

  it("treats uppercase and mixed-case file URLs like absolute paths in a package", () => {
    const url = pathToFileURL(join(ROOT, "packages/core/src/index.ts")).href;
    const upper = url.replace(/^file:/, "FILE:");
    const mixed = url.replace(/^file:/, "FiLe:");
    expectClean(`export { x } from ${JSON.stringify(upper)};`, CORE);
    expectClean(`export { x } from ${JSON.stringify(mixed)};`, CORE);
  });

  it("rejects a statically known concatenated dynamic import", () => {
    expectOne(
      'const ui = import("@guia-la/ui" + "/src/x");',
      CORE,
      "@guia-la/ui/src/x",
    );
  });

  it("rejects a statically known concatenated require", () => {
    expectOne('require("@guia-la/ui" + "/src/x");', CORE, "@guia-la/ui/src/x");
  });

  for (const [name, wrap] of Object.entries(WRAPPERS)) {
    it("judges a literal inside a TypeScript " + name, () => {
      expectOne(
        `const ui = import(${wrap('"@guia-la/ui/src/x"')});`,
        CORE,
        "@guia-la/ui/src/x",
      );
    });
  }

  it("allows a declared dependency subpath", () => {
    expectClean('import { identity } from "@guia-la/core/identity";', UI);
  });

  it("allows a declared dev dependency in production code", () => {
    expectClean('import { splitSql } from "@guia-la/testing/sql-split";', DB);
  });

  it("allows a package to import itself", () => {
    expectClean(
      'import { loadFixture } from "@guia-la/testing/fixtures";',
      TESTING,
    );
  });

  it("allows a local JSON file", () => {
    expectClean('import data from "./data.json";', CORE);
  });

  it("allows Node built-ins", () => {
    expectClean('import path from "node:path";\nimport fs from "fs";', CORE);
  });

  it("allows root-declared vitest in a test file", () => {
    expectClean('import { describe } from "vitest";', CORE_TEST);
  });

  // An app is a top of the workspace, not a library: a package that reaches
  // into it inverts the layering, and only the regression suite may do so.
  it("rejects a production package importing app source", () => {
    expectOne(
      'import { startJourneyAttempt } from "../../../apps/app/src/hooks/use-destination";',
      CORE,
      "apps/app/src/hooks/use-destination",
    );
  });

  it("allows the app regression relative import from testing", () => {
    expectClean(
      'import { startJourneyAttempt } from "../../../apps/app/src/hooks/use-destination";',
      TESTING_REGRESSION,
    );
  });

  it("allows root-declared test tooling in a test file", () => {
    expectClean(
      'import { Window } from "happy-dom";',
      "packages/testing/src/network.test.ts",
    );
  });

  it("rejects root-declared test tooling in production code", () => {
    expectOne('import { Window } from "happy-dom";', CORE, "happy-dom");
  });

  it("allows the app path alias in a package regression test", () => {
    expectClean(
      'export { default } from "@/app/[locale]/places/index";',
      TESTING_REGRESSION,
    );
  });

  it("rejects the app path alias in a test outside the testing package", () => {
    expectOne(
      'export { default } from "@/app/[locale]/places/index";',
      "packages/core/src/sample.test.ts",
      "@/app/[locale]/places/index",
    );
  });

  it("rejects the app path alias in production package code", () => {
    expectOne(
      'export { default } from "@/app/[locale]/places/index";',
      TESTING,
      "@/app/[locale]/places/index",
    );
  });
});

describe("blocks app source paths", () => {
  const REJECTED = [
    "@guia-la/ui/src/components/hitSlop",
    "@guia-la/ui/src",
    "@guia-la/ui/src/a/b",
  ];
  for (const specifier of REJECTED) {
    it("rejects " + specifier, () => {
      expectOne(`import { x } from "${specifier}";`, APP, specifier);
    });
  }

  // The subpath of a bare specifier is path text: a "." or an empty segment
  // spells the same file as none at all.
  for (const specifier of [
    "@guia-la/map/./src/index.ts",
    "@guia-la/map//src/index.ts",
  ]) {
    it("rejects " + specifier, () => {
      expectOne(`import { x } from "${specifier}";`, APP, specifier);
    });
  }

  it("allows a non-src subpath spelled with a dot segment", () => {
    expectClean('import { x } from "@guia-la/ui/./src-tools";', APP);
  });

  it("rejects a relative path into a package src directory", () => {
    expectOne(
      'import { x } from "../../../packages/ui/src/components/Button";',
      APP,
      "../../../packages/ui/src/components/Button",
    );
  });

  it("treats backslash and slash relative specifiers the same in an app", () => {
    const slash = "../../../packages/ui/src/components/hitSlop";
    const backslash = "..\\..\\..\\packages\\ui\\src\\components\\hitSlop";
    expectOne(`const ui = import(${JSON.stringify(slash)});`, APP, slash);
    expectOne(
      `const ui = import(${JSON.stringify(backslash)});`,
      APP,
      backslash,
    );
  });

  it("rejects a leading-space file URL into a package src directory", () => {
    const url = pathToFileURL(
      join(ROOT, "packages/ui/src/components/hitSlop.ts"),
    ).href;
    expectOne(
      `const ui = import(${JSON.stringify(" " + url)});`,
      "apps/api/src/index.ts",
      url,
    );
  });

  it("rejects an encoded relative traversal into a package src directory", () => {
    const spec = "./%2e%2e/../../packages/ui/src/components/hitSlop.ts";
    expectOne(
      `const ui = import(${JSON.stringify(spec)});`,
      "apps/api/src/index.ts",
      spec,
    );
  });

  it("keeps valid local imports clean alongside URL normalization", () => {
    expectClean('const m = import(" ./helper");', APP);
    expectClean('const m = import("./%2e/helper");', APP);
    const own = pathToFileURL(
      join(ROOT, "apps/app/src/lib/link-target-style.ts"),
    ).href;
    expectClean(`const m = import(${JSON.stringify(" " + own)});`, APP);
  });

  it("rejects a query-bearing encoded relative traversal into a package src directory", () => {
    const spec = "./%2e%2e/../../packages/ui/src/components/hitSlop.ts?x=%";
    expectOne(
      `const ui = import(${JSON.stringify(spec)});`,
      "apps/api/src/index.ts",
      spec,
    );
  });

  it("rejects a query-bearing relative traversal whose query contains traversal text", () => {
    const spec =
      "../../../packages/ui/src/components/hitSlop.ts?x=/../../../../outside";
    expectOne(
      `const ui = import(${JSON.stringify(spec)});`,
      "apps/api/src/index.ts",
      spec,
    );
  });

  it("keeps legitimate query-bearing local imports clean", () => {
    expectClean('const m = import("./%2e/helper?x=1");', APP);
    expectClean('const m = import("./helper?x=/../../../../outside");', APP);
    const own =
      pathToFileURL(join(ROOT, "apps/app/src/lib/link-target-style.ts")).href +
      "?v=1";
    expectClean(`const m = import(${JSON.stringify(own)});`, APP);
    expectClean('export { x } from "./%2e/sample?cache=1#frag";', CORE);
  });

  it("treats backslash and slash incomplete relative prefixes the same in an app", () => {
    const slash = "../../../packages/ui/src/";
    expectOne(
      "const mod = import(`../../../packages/ui/src/${name}`);",
      APP,
      slash,
    );
    const backslash = "..\\..\\..\\packages\\ui\\src\\";
    const escaped = backslash.replaceAll("\\", "\\\\");
    expectOne("const mod = import(`" + escaped + "${name}`);", APP, backslash);
  });

  it("rejects a relative shortcut through a workspace symlink", () => {
    expectOne(
      'import { x } from "../node_modules/@guia-la/ui/src/components/hitSlop";',
      APP,
      "../node_modules/@guia-la/ui/src/components/hitSlop",
    );
  });

  it("rejects app alias traversal into a package src directory", () => {
    expectOne(
      'import { x } from "@/../../../packages/ui/src/components/hitSlop";',
      APP,
      "@/../../../packages/ui/src/components/hitSlop",
    );
  });

  it("rejects app alias traversals whose suffix starts with a slash", () => {
    // `@/` + `/..`: the suffix stays relative to the app source (or assets)
    // directory; it must not be read as an absolute path from the root.
    for (const spec of [
      "@//../../../packages/ui/src/components/hitSlop",
      "@/assets//../../../packages/ui/src/components/hitSlop",
    ]) {
      const messages = lint(`import { x } from ${JSON.stringify(spec)};`, APP);
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatchObject({
        ruleId: "workspace/boundary",
        severity: 2,
        messageId: "appSource",
      });
    }
  });

  it("keeps a doubled-slash alias inside the app clean", () => {
    expectClean('import { x } from "@//lib/helper";', APP);
    expectClean('import logo from "@/assets//logo.png";', APP);
  });

  it("rejects a local path to a package directory", () => {
    expectOne(
      'import { Button } from "../../../packages/ui";',
      APP,
      "../../../packages/ui",
    );
  });

  it("rejects a package directory through the node_modules symlink", () => {
    expectOne(
      'import { Button } from "../node_modules/@guia-la/ui";',
      APP,
      "../node_modules/@guia-la/ui",
    );
  });

  it("rejects an app alias path to a package directory", () => {
    expectOne(
      'import { Button } from "@/../../../packages/ui";',
      APP,
      "@/../../../packages/ui",
    );
  });

  it("rejects a direct node_modules import in app code", () => {
    expectOne(
      'export { parse } from "../node_modules/yaml/dist/index.js";',
      APP,
      "../node_modules/yaml/dist/index.js",
    );
  });

  it("rejects a statically known template-substitution import", () => {
    expectOne(
      'const ui = import(`@guia-la/ui/src/${"components/hitSlop"}`);',
      APP,
      "@guia-la/ui/src/components/hitSlop",
    );
  });

  it("rejects app assets alias traversal into a package src directory", () => {
    expectOne(
      'import { x } from "@/assets/../../../packages/ui/src/components/hitSlop";',
      APP,
      "@/assets/../../../packages/ui/src/components/hitSlop",
    );
  });

  it("allows a legitimate app asset import", () => {
    expectClean('import logo from "@/assets/logo.png";', APP);
  });

  it("rejects app assets alias traversal that escapes the app in the test alias", () => {
    expectOne(
      'import { x } from "@/assets/../../../../packages/ui/src/components/hitSlop";',
      APP,
      "@/assets/../../../../packages/ui/src/components/hitSlop",
    );
  });

  it("rejects an app asset alias that leaves the app directory", () => {
    expectOne(
      'import { x } from "@/assets/../../../../shared/file";',
      APP,
      "@/assets/../../../../shared/file",
    );
  });

  it("leaves an incomplete alias prefix that can resolve inside the app unchecked", () => {
    expectClean("const mod = import(`@/../../../.${name}`);", APP);
    expectClean(
      'const mod = import(`@/../../../.${"/apps/app/src/lib/link-target-style"}`);',
      APP,
    );
  });

  it("rejects an incomplete alias prefix that leaves the app at a segment boundary", () => {
    expectOne(
      "const mod = import(`@/../../../packages/${name}`);",
      APP,
      "@/../../../packages/",
    );
  });

  it("leaves an incomplete alias prefix with an unfinished ancestor segment unchecked", () => {
    expectClean("const mod = import(`@/../../ap${name}`);", APP);
    expectClean(
      'const mod = import(`@/../../ap${"p/src/lib/link-target-style"}`);',
      APP,
    );
  });

  it("rejects an incomplete alias prefix with a completed ancestor segment that leaves the app", () => {
    expectOne("const mod = import(`@/../../ap/${name}`);", APP, "@/../../ap/");
  });

  it("rejects a file URL into a package src directory from an app", () => {
    const url = pathToFileURL(
      join(ROOT, "packages/ui/src/components/hitSlop.ts"),
    ).href;
    expectOne(`const ui = import(${JSON.stringify(url)});`, APP, url);
  });

  it("treats an absolute path and its file URL the same in an app", () => {
    const abs = join(ROOT, "packages/ui/src/components/hitSlop.ts");
    const url = pathToFileURL(abs).href;
    expectOne(`const ui = import(${JSON.stringify(abs)});`, APP, abs);
    expectOne(`const ui = import(${JSON.stringify(url)});`, APP, url);
  });

  it("rejects uppercase and mixed-case file URLs into a package src directory from an app", () => {
    const url = pathToFileURL(
      join(ROOT, "packages/ui/src/components/hitSlop.ts"),
    ).href;
    const upper = url.replace(/^file:/, "FILE:");
    const mixed = url.replace(/^file:/, "FiLe:");
    expectOne(`const ui = import(${JSON.stringify(upper)});`, APP, upper);
    expectOne(`const ui = import(${JSON.stringify(mixed)});`, APP, mixed);
  });

  it("leaves wholly unknown computed specifiers unchecked", () => {
    expectClean("const ui = import(name);", APP);
  });

  it("leaves a non-conclusive static prefix unchecked", () => {
    expectClean(
      'const ui = import(`@guia-la/ui/components/${name}`);\nconst dynamic = import("@guia-la/ui/components/" + name);',
      APP,
    );
    expectClean("const ui = import(`@guia-la/ui/components/${name}`);", CORE);
  });

  it("rejects a conclusive deep import template prefix in an app", () => {
    expectOne(
      "const ui = import(`@guia-la/ui/src/components/${name}`);",
      APP,
      "@guia-la/ui/src/components/",
    );
  });

  it("rejects a conclusive deep import concatenation prefix in an app", () => {
    expectOne(
      'const ui = import("@guia-la/ui/src/components/" + name);',
      APP,
      "@guia-la/ui/src/components/",
    );
  });

  it("leaves an incomplete package src prefix with an open segment unchecked in an app", () => {
    expectClean("const ui = import(`@guia-la/ui/src${suffix}`);", APP);
  });

  it("rejects a package src prefix with a confirmed segment boundary in an app", () => {
    expectOne(
      "const ui = import(`@guia-la/ui/src/${suffix}`);",
      APP,
      "@guia-la/ui/src/",
    );
  });

  it("leaves an incomplete relative package prefix unchecked in an app", () => {
    expectClean("const mod = import(`../../../packages/ui/${filename}`);", APP);
  });

  it("rejects a relative package src prefix with a confirmed segment boundary in an app", () => {
    expectOne(
      "const mod = import(`../../../packages/ui/src/${filename}`);",
      APP,
      "../../../packages/ui/src/",
    );
  });

  it("ignores a nested empty packages/apps pair and still reports", () => {
    const root = mkdtempSync(join(tmpdir(), "workspace-boundary-"));
    try {
      writeFileSync(
        join(root, "pnpm-workspace.yaml"),
        "packages:\n  - apps/*\n  - packages/*\n",
      );
      const nested = join(root, "apps", "app", "nested");
      mkdirSync(join(nested, "packages"), { recursive: true });
      mkdirSync(join(nested, "apps"), { recursive: true });
      const importer = join(nested, "src", "sample.ts");
      const messages = lint(
        'export { x } from "@guia-la/ui/src/components/hitSlop";',
        importer,
        root,
      );
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatchObject({
        ruleId: "workspace/boundary",
        severity: 2,
      });
      expect(messages[0].message).toContain("apps/app/nested/src/sample.ts");
      expect(messages[0].message).toContain(
        "@guia-la/ui/src/components/hitSlop",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects an app reaching a nested package src directory", () => {
    // packages/widgets/guides sits two levels under packages/: the source
    // boundary must follow the package root, not a fixed depth.
    expectOne(
      'export { x } from "../../../packages/widgets/guides/src/screen";',
      APP,
      "../../../packages/widgets/guides/src/screen",
    );
  });

  it("reads the nearest manifest for a nested workspace package", () => {
    const root = mkdtempSync(join(tmpdir(), "workspace-boundary-"));
    try {
      writeFileSync(
        join(root, "pnpm-workspace.yaml"),
        "packages:\n  - apps/*\n  - packages/*\n  - packages/widgets/*\n",
      );
      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({ name: "root", devDependencies: { vitest: "1" } }),
      );
      const widget = join(root, "packages", "widgets", "guides");
      mkdirSync(join(widget, "src"), { recursive: true });
      writeFileSync(
        join(widget, "package.json"),
        JSON.stringify({
          name: "@guia-la/widgets-guides",
          dependencies: { "@guia-la/ui": "workspace:*" },
        }),
      );
      const importer = join(widget, "src", "screen.ts");
      // Declared by the nearest manifest: clean, even though no
      // packages/widgets/package.json exists.
      expect(
        lint('import { Button } from "@guia-la/ui";', importer, root),
      ).toEqual([]);
      // Undeclared anywhere: still reported, naming the nearest manifest.
      const messages = lint(
        'import { thing } from "@guia-la/core";',
        importer,
        root,
      );
      expect(messages).toHaveLength(1);
      expect(messages[0].message).toContain(
        "packages/widgets/guides/package.json",
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  for (const { kind, ...spellings } of TRAVERSALS) {
    for (const [spelling, spec] of Object.entries(spellings)) {
      it(`rejects a ${kind} traversal spelled as ${spelling}`, () => {
        const messages = lint(
          `const mod = import(${JSON.stringify(spec)});`,
          APP,
        );
        expect(messages).toHaveLength(1);
        expect(messages[0]).toMatchObject({
          ruleId: "workspace/boundary",
          severity: 2,
          messageId: "appSource",
        });
        expect(messages[0].message).toBe(
          `${APP} imports ${spec} from a package src directory; use the package's public entry point`,
        );
      });
    }
  }

  it("keeps legitimate imports clean across spelling kinds", () => {
    for (const source of [
      "./lib/helper",
      ".\\lib\\helper",
      "@/lib/foo",
      "@/lib\\foo",
      "@/assets/logo.png",
      "@/assets\\logo.png",
    ]) {
      expectClean(`import { x } from ${JSON.stringify(source)};`, APP);
    }
    const own = pathToFileURL(
      join(ROOT, "apps/app/src/lib/link-target-style.ts"),
    ).href;
    expectClean(`const m = import(${JSON.stringify(own)});`, APP);
    expectClean(
      `const m = import(${JSON.stringify(own.replace("link-target-style.ts", "%6cink-target-style.ts"))});`,
      APP,
    );
  });

  const ALLOWED = [
    "@guia-la/core/identity",
    "@guia-la/fixtures/profile",
    "@guia-la/ui",
    "@guia-la/ui/src-tools",
    "@/lib/foo",
    "./helper",
  ];
  for (const specifier of ALLOWED) {
    it("allows " + specifier, () => {
      expectClean(`import { x } from "${specifier}";`, APP);
    });
  }
});

/**
 * The same rule through the root config: proves eslint.config.js registers it
 * for real workspace paths, with no test-only overrides. Paths are relative to
 * the repo root ESLint runs from.
 */
describe("enforces workspace boundaries through the root config", () => {
  let eslint: ESLint;
  beforeAll(() => {
    eslint = new ESLint({ cwd: ROOT });
  }, 120_000);

  /**
   * Lints one source text at one workspace path with the real config and
   * returns its boundary messages. A parse failure or an ignored file is never
   * a boundary result, so both fail here before any rule assertion.
   */
  async function lintBoundary(source: string, filePath: string) {
    const [result] = await eslint.lintText(source, { filePath });
    expect(result).toBeDefined();
    const messages = result?.messages ?? [];
    expect(result?.ignored).not.toBe(true);
    expect(
      messages.filter(
        (message) => message.fatal === true || message.ruleId === null,
      ),
    ).toEqual([]);
    return messages.filter(
      (message) => message.ruleId === "workspace/boundary",
    );
  }

  /** Exactly one boundary error at error severity. */
  async function expectOneBoundary(source: string, filePath: string) {
    const messages = await lintBoundary(source, filePath);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      ruleId: "workspace/boundary",
      severity: 2,
    });
  }

  const DEEP_SOURCE = 'export { x } from "@guia-la/ui/src/components/hitSlop";';

  it.each([APP, "apps/api/src/sample.ts", "apps/storybook/src/sample.ts"])(
    "reports one boundary error for a deep source import in %s",
    async (file) => {
      await expectOneBoundary(DEEP_SOURCE, file);
    },
    120_000,
  );

  it("reports one boundary error for an undeclared package import in a package", async () => {
    await expectOneBoundary(
      'export { Button } from "@guia-la/ui";',
      "packages/core/src/sample.ts",
    );
  }, 120_000);

  it.each([
    "@guia-la/ui/src-tools",
    "@guia-la/fixtures/profile",
    "@guia-la/core/identity",
  ])(
    "allows %s in the app",
    async (specifier) => {
      expect(
        await lintBoundary(`export { x } from "${specifier}";`, APP),
      ).toEqual([]);
    },
    120_000,
  );

  it("allows a test comparing against app code", () => {
    expectClean(
      'import { tidePointsSchema as apiSchema } from "../../../apps/api/src/tides";',
      "packages/db/src/tide-points.test.ts",
    );
  });

  it("rejects one application importing another", () => {
    expectOne(
      'import { handler } from "../../api/src/index";',
      APP,
      "apps/api/src/index",
    );
  });

  it("enforces boundaries when ESLint runs with cwd apps/app", async () => {
    const appEslint = new ESLint({ cwd: join(ROOT, "apps/app") });
    const [result] = await appEslint.lintText(DEEP_SOURCE, {
      filePath: join(ROOT, APP),
    });
    const messages = (result?.messages ?? []).filter(
      (message) => message.ruleId === "workspace/boundary",
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      ruleId: "workspace/boundary",
      severity: 2,
    });
  }, 120_000);

  it("anchors the root config scope when ESLint runs with cwd apps/app and an explicit config file", async () => {
    const appEslint = new ESLint({
      cwd: join(ROOT, "apps/app"),
      overrideConfigFile: join(ROOT, "eslint.config.js"),
    });
    const [result] = await appEslint.lintText(DEEP_SOURCE, {
      filePath: join(ROOT, APP),
    });
    const messages = result?.messages ?? [];
    expect(
      messages.filter(
        (message) => message.fatal === true || message.ruleId === null,
      ),
    ).toEqual([]);
    const boundary = messages.filter(
      (message) => message.ruleId === "workspace/boundary",
    );
    expect(boundary).toHaveLength(1);
    expect(boundary[0]).toMatchObject({
      ruleId: "workspace/boundary",
      severity: 2,
    });
  }, 120_000);
});
