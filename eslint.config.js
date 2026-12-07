// Flat ESLint config: eslint-config-expo for apps/app, typescript-eslint for
// packages and root scripts (Phase 02, task 02-5).
import { defineConfig, globalIgnores } from "eslint/config";
import expoConfig from "eslint-config-expo/flat.js";
import tseslint from "typescript-eslint";

import dbBoundary from "./tools/eslint-rules/db-boundary.config.mjs";
import i18n from "./tools/eslint-rules/index.mjs";

// An esquery regex: the packages neither @guia-la/contracts nor
// @guia-la/api-client may reach. The no-restricted-imports block at the end of
// this file lists the same ones for import and export declarations.
const FORBIDDEN_SOURCE =
  "/^(?:@guia-la\\/db(?:\\/|$)|@cloudflare\\/|drizzle-orm(?:\\/|$)|hono(?:\\/|$)|wrangler(?:\\/|$))/";

export default defineConfig(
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
  // Spec 07 req. 2: outside packages/db nothing reaches D1 or Drizzle except
  // through the repository (also runnable alone: pnpm lint:db-boundary).
  ...dbBoundary,
  // 07-4d: the shared contract/client packages are what every consumer may
  // import. They must stay free of the data layer, the Worker runtime and the
  // HTTP framework; packages/api-client/src/boundary.test.ts proves the same
  // over package.json, tsconfig and every module specifier the TypeScript
  // parser finds. no-restricted-imports reads import and export declarations
  // and `import x = require()` only, so require() and import() get their own
  // selectors (tools/eslint-rules/package-boundary.test.ts).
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
        {
          selector: `CallExpression[callee.name='require'][arguments.0.type='Literal'][arguments.0.value=${FORBIDDEN_SOURCE}]`,
          message:
            "contracts and api-client may not require() packages/db, drizzle-orm, @cloudflare/*, hono or wrangler",
        },
        {
          selector: `ImportExpression[source.type='Literal'][source.value=${FORBIDDEN_SOURCE}]`,
          message:
            "contracts and api-client may not import() packages/db, drizzle-orm, @cloudflare/*, hono or wrangler",
        },
      ],
    },
  },
);
