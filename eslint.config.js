// Flat ESLint config: eslint-config-expo for apps/app, typescript-eslint for
// packages and root scripts (Phase 02, task 02-5).
import { defineConfig, globalIgnores } from "eslint/config";
import expoConfig from "eslint-config-expo/flat.js";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import tseslint from "typescript-eslint";

import dbBoundary from "./tools/eslint-rules/db-boundary.config.mjs";
import i18n from "./tools/eslint-rules/index.mjs";
import workspaceBoundary from "./tools/eslint-rules/workspace-boundary.mjs";

// Every file glob below is relative to the repo root, wherever ESLint runs from.
const ROOT = dirname(fileURLToPath(import.meta.url));

// An esquery regex: the packages neither @guia-la/contracts nor
// @guia-la/api-client may reach. The no-restricted-imports block at the end of
// this file lists the same ones for import and export declarations.
const FORBIDDEN_SOURCE =
  "/^(?:@guia-la\\/db(?:\\/|$)|@cloudflare\\/|drizzle-orm(?:\\/|$)|hono(?:\\/|$)|wrangler(?:\\/|$))/";

/**
 * esquery attribute tests for a module text at `path`: a string literal, or a
 * template literal without substitutions. The cooked text is what the runtime
 * sees; a template with substitutions has no static text to read.
 */
const moduleText = (path) => [
  `[${path}.type='Literal'][${path}.value=${FORBIDDEN_SOURCE}]`,
  `[${path}.type='TemplateLiteral'][${path}.expressions.length=0][${path}.quasis.0.value.cooked=${FORBIDDEN_SOURCE}]`,
];

/**
 * The three import forms no-restricted-imports never sees: where its module
 * text sits in the node, and what to say. Each gets one selector per spelling.
 */
const RESTRICTED_SYNTAX = [
  {
    node: "CallExpression[callee.name='require']",
    text: "arguments.0",
    message:
      "contracts and api-client may not require() packages/db, drizzle-orm, @cloudflare/*, hono or wrangler",
  },
  {
    node: "ImportExpression",
    text: "source",
    message:
      "contracts and api-client may not import() packages/db, drizzle-orm, @cloudflare/*, hono or wrangler",
  },
  {
    node: "TSImportType",
    text: "source",
    message:
      "contracts and api-client may not take types from packages/db, drizzle-orm, @cloudflare/*, hono or wrangler with import()",
  },
];

const configs = [
  globalIgnores([
    "**/node_modules/",
    "**/dist/",
    "**/coverage/",
    "**/.expo/",
    "**/example/",
    ".worktrees/",
    "apps/app/assets/",
    "apps/app/scripts/reset-project.js",
    "apps/app/.rnstorybook/storybook.requires.ts",
  ]),
  {
    files: ["apps/app/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}"],
    extends: [expoConfig],
    settings: {
      // Resolve the app's `@/*` tsconfig path alias for import/no-unresolved
      // (the app tsconfig owns the alias mapping).
      "import/resolver": {
        typescript: {
          project: ["apps/app/tsconfig.json"],
        },
      },
    },
  },
  // Dedicated app builds must not pull every destination into the bundle.
  // Tests may use the all-fixtures registry; production source uses /profile.
  {
    files: ["apps/app/src/**/*.{js,jsx,mjs,cjs,ts,tsx}"],
    ignores: ["**/*.{test,spec}.{js,jsx,mjs,cjs,ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@guia-la/fixtures",
              message:
                "Import @guia-la/fixtures/profile so Metro bundles only the selected destination.",
            },
          ],
        },
      ],
    },
  },
  {
    files: [
      "packages/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}",
      "apps/api/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}",
      "apps/storybook/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}",
      "tools/**/*.{js,mjs,cjs,ts}",
      "*.{js,mjs,cjs,ts}",
      "scripts/**/*.{js,mjs,cjs,ts}",
    ],
    extends: [tseslint.configs.recommended],
  },
  // D-14: no hardcoded user-facing strings in app/UI source. Tests and
  // stories are fixtures (they assert on or demo literal copy), so they are
  // excluded here; the rule itself has no file allow-list.
  {
    files: ["apps/app/src/**/*.{tsx,jsx}", "packages/ui/src/**/*.{tsx,jsx}"],
    ignores: ["**/*.{test,spec}.{tsx,jsx}", "**/*.stories.{tsx,jsx}"],
    plugins: { i18n },
    rules: { "i18n/no-user-facing-literal": "error" },
  },
  // #115: a package imports only what its own manifest declares, and an app
  // never reaches a package's src directory. Apps and packages only, tests
  // included (tools/eslint-rules/workspace-boundary.test.ts proves the wiring).
  {
    files: [
      "apps/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}",
      "packages/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}",
    ],
    plugins: { workspace: workspaceBoundary },
    rules: { "workspace/boundary": "error" },
  },
  // Spec 07 req. 2: outside packages/db nothing reaches D1 or Drizzle except
  // through the repository (also runnable alone: pnpm lint:db-boundary).
  ...dbBoundary,
  // 07-4d: the shared contract/client packages are what every consumer may
  // import. They must stay free of the data layer, the Worker runtime and the
  // HTTP framework; packages/api-client/src/boundary.test.ts proves the same
  // over package.json, tsconfig and every module specifier the TypeScript
  // parser finds. no-restricted-imports reads import and export declarations
  // and `import x = require()` only, so require(), import() and `import()`
  // types get their own selectors (tools/eslint-rules/package-boundary.test.ts).
  {
    files: [
      "packages/contracts/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}",
      "packages/api-client/**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@guia-la/db", "@guia-la/db/*"],
              message: "contracts and api-client may not import packages/db",
            },
            {
              group: ["drizzle-orm", "drizzle-orm/*"],
              message: "contracts and api-client may not import drizzle-orm",
            },
            {
              group: ["@cloudflare/*"],
              message:
                "contracts and api-client may not import Cloudflare types",
            },
            {
              group: ["hono", "hono/*"],
              message: "contracts and api-client may not import hono",
            },
            {
              group: ["wrangler", "wrangler/*"],
              message: "contracts and api-client may not import wrangler",
            },
            {
              group: [
                "../../db",
                "../../db/*",
                "../../../apps",
                "../../../apps/*",
              ],
              message:
                "relative imports into packages/db or apps/ are forbidden",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        ...RESTRICTED_SYNTAX.flatMap(({ node, text, message }) =>
          moduleText(text).map((attribute) => ({
            selector: node + attribute,
            message,
          })),
        ),
      ],
    },
  },
];

export default defineConfig(
  ...configs.map((config) => ({ basePath: ROOT, ...config })),
);
