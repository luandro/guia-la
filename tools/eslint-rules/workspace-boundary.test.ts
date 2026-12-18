import { Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, it } from "vitest";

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

function lint(source: string, filename: string) {
  return new Linter().verify(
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

  it("allows the app regression relative import from testing", () => {
    expectClean(
      'import { startJourneyAttempt } from "../../../apps/app/src/hooks/use-destination";',
      TESTING_REGRESSION,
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

  it("rejects a relative path into a package src directory", () => {
    expectOne(
      'import { x } from "../../../packages/ui/src/components/Button";',
      APP,
      "../../../packages/ui/src/components/Button",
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
