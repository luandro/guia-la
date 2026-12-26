// Flat ESLint config: eslint-config-expo for apps/app, typescript-eslint for
// packages and root scripts (Phase 02, task 02-5).
import { builtinModules } from "node:module";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

import { defineConfig, globalIgnores } from "eslint/config";
import expoConfig from "eslint-config-expo/flat.js";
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
const moduleText = (path, source = FORBIDDEN_SOURCE) => [
  `[${path}.type='Literal'][${path}.value=${source}]`,
  `[${path}.type='TemplateLiteral'][${path}.expressions.length=0][${path}.quasis.0.value.cooked=${source}]`,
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

const SOURCE_EXTENSIONS = "{js,jsx,mjs,cjs,ts,tsx,mts,cts}";
const SOURCE_FILES = `*.${SOURCE_EXTENSIONS}`;
const FIXTURE_FILES = `*.{test,stories}.${SOURCE_EXTENSIONS}`;
const TEST_FILES = `*.test.${SOURCE_EXTENSIONS}`;
const STORY_FILES = `*.stories.${SOURCE_EXTENSIONS}`;
const TEST_MODULES = [
  "vitest",
  ...builtinModules.map((name) =>
    name.startsWith("node:") ? name : `(?:node:)?${name}`,
  ),
].join("|");
const WIDGETS = "packages/widgets";
const WIDGET_IDS = [
  "places",
  "transport",
  "tides",
  "local-services",
  "trails",
  "guides",
];
const WIDGET_DEPENDENCIES = [
  "widget-sdk",
  "ui",
  "core",
  "map",
  "api-client",
  "contracts",
];
// The rendering platform every widget screen needs (hooks, layout views).
// Exact names only: react-dom, react-native-web and deep paths stay out.
const WIDGET_PLATFORM_MODULES = ["react", "react-native"];
const WIDGET_IMPORT_MESSAGE =
  "Widgets may only import their own package and the approved widget dependencies";
const APP_IMPORT_MESSAGE =
  "Only the generated registry and widget route stubs may import widget packages";
const WIDGET_PACKAGE = "^@guia-la/widgets-";
const GENERATED_WIDGET_FILES = [
  `apps/app/src/generated/**/${SOURCE_FILES}`,
  `apps/app/src/app/\\[locale\\]/(widgets)/widgets/*/**/${SOURCE_FILES}`,
];

// Dedicated app builds import @guia-la/fixtures/profile, never the barrel
// that holds every destination. Two blocks below restate this path, because
// a later block's no-restricted-imports options replace an earlier block's.
const APP_FIXTURES_PATH = {
  name: "@guia-la/fixtures",
  message:
    "Import @guia-la/fixtures/profile so Metro bundles only the selected destination.",
};

const restrictModules = (regex, message) => ({
  "no-restricted-imports": [
    "error",
    { patterns: [{ regex, caseSensitive: true, message }] },
  ],
  "no-restricted-syntax": [
    "error",
    ...RESTRICTED_SYNTAX.flatMap(({ node, text }) =>
      moduleText(text, `/${regex.replaceAll("/", "\\/")}/`).map(
        (attribute) => ({
          selector: node + attribute,
          message,
        }),
      ),
    ),
  ],
});

const widgetImportPattern = (id, files) => {
  const allowed = [
    ...WIDGET_DEPENDENCIES,
    ...(id ? [`widgets-${id}`] : []),
    ...(files !== SOURCE_FILES ? ["testing"] : []),
  ].join("|");
  const testModules = files === TEST_FILES ? `|(?:${TEST_MODULES})$` : "";
  const platform = `|(?:${WIDGET_PLATFORM_MODULES.join("|")})$`;
  return `^(?!(?:\\.{1,2})(?:/|$)|@guia-la/(?:${allowed})(?:/|$)${platform}${testModules})`;
};

// The standard rule handles the direct cross-widget spelling from src/.
// Resolve all other path specifiers against the importing file, since the
// number of parent segments that can stay inside a widget varies by file.
const directCrossWidget = (id) =>
  `^\\.\\./\\.\\./(?:${WIDGET_IDS.filter((other) => other !== id).join("|")})(?:/(?!\\.{1,2}(?:/|$))[^/]+)*/?$`;

const inside = (directory, path) => {
  const rest = relative(directory, path);
  return rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
};

const widgetPaths = {
  rules: {
    "relative-import": {
      meta: {
        schema: [],
        messages: { widget: WIDGET_IMPORT_MESSAGE, app: APP_IMPORT_MESSAGE },
      },
      create(context) {
        const file = relative(ROOT, context.filename);
        const [scope, group, id] = file.split(sep);
        const fromWidget = scope === "packages" && group === "widgets";
        const widgetRoot = resolve(ROOT, WIDGETS);
        const packageRoot = resolve(widgetRoot, id);
        const directory = dirname(context.filename);
        const directPattern =
          WIDGET_IDS.includes(id) && directory === resolve(packageRoot, "src")
            ? new RegExp(directCrossWidget(id))
            : null;

        const check = (source) => {
          const value =
            source?.type === "TemplateLiteral" &&
            source.expressions.length === 0
              ? source.quasis[0].value.cooked
              : source?.value;
          if (
            typeof value !== "string" ||
            (!/^\.{1,2}(?:\/|$)/.test(value) &&
              (fromWidget || !isAbsolute(value)))
          )
            return;

          const target = resolve(directory, value);
          if (
            fromWidget
              ? !inside(packageRoot, target) && !directPattern?.test(value)
              : inside(widgetRoot, target)
          ) {
            context.report({
              node: source,
              messageId: fromWidget ? "widget" : "app",
            });
          }
        };

        return {
          "ImportDeclaration, ExportNamedDeclaration, ExportAllDeclaration, ImportExpression, TSImportType":
            (node) => check(node.source),
          "CallExpression[callee.name='require']": (node) =>
            check(node.arguments[0]),
          TSExternalModuleReference: (node) => check(node.expression),
        };
      },
    },
  },
};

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
          paths: [APP_FIXTURES_PATH],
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
    files: [
      "apps/app/src/**/*.{tsx,jsx}",
      "packages/ui/src/**/*.{tsx,jsx}",
      "packages/widgets/*/src/**/*.{tsx,jsx}",
    ],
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
  {
    files: [`${WIDGETS}/**/${SOURCE_FILES}`],
    rules: restrictModules(
      widgetImportPattern(null, SOURCE_FILES),
      WIDGET_IMPORT_MESSAGE,
    ),
  },
  ...WIDGET_IDS.flatMap((id) =>
    [SOURCE_FILES, TEST_FILES, STORY_FILES].flatMap((filenames) => {
      const root = `${WIDGETS}/${id}`;
      const ignores =
        filenames === SOURCE_FILES ? [`${root}/**/${FIXTURE_FILES}`] : [];
      const pattern = widgetImportPattern(id, filenames);
      return [
        {
          files: [`${root}/**/${filenames}`],
          ignores,
          rules: restrictModules(pattern, WIDGET_IMPORT_MESSAGE),
        },
        {
          files: [`${root}/src/${filenames}`],
          ignores,
          rules: restrictModules(
            `${pattern}|${directCrossWidget(id)}`,
            WIDGET_IMPORT_MESSAGE,
          ),
        },
      ];
    }),
  ),
  {
    files: [`${WIDGETS}/**/${SOURCE_FILES}`, `apps/app/**/${SOURCE_FILES}`],
    ignores: GENERATED_WIDGET_FILES,
    plugins: { "widget-paths": widgetPaths },
    rules: { "widget-paths/relative-import": "error" },
  },
  {
    files: [`apps/app/**/${SOURCE_FILES}`],
    ignores: GENERATED_WIDGET_FILES,
    rules: restrictModules(WIDGET_PACKAGE, APP_IMPORT_MESSAGE),
  },
  // Restate the fixture path beside the widget pattern for app production
  // source, or the block above would drop it there.
  {
    files: [`apps/app/src/**/${SOURCE_FILES}`],
    ignores: [
      ...GENERATED_WIDGET_FILES,
      "**/*.{test,spec}.{js,jsx,mjs,cjs,ts,tsx}",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [APP_FIXTURES_PATH],
          patterns: [
            {
              regex: WIDGET_PACKAGE,
              caseSensitive: true,
              message: APP_IMPORT_MESSAGE,
            },
          ],
        },
      ],
    },
  },
  {
    files: GENERATED_WIDGET_FILES,
    rules: {
      "no-restricted-syntax": [
        "error",
        ...moduleText("source", "/^@guia-la\\/widgets-/").map((attribute) => ({
          selector: "ExportAllDeclaration" + attribute,
          message: "Generated code must import widget packages explicitly",
        })),
      ],
    },
  },
];

export default defineConfig(
  ...configs.map((config) => ({ basePath: ROOT, ...config })),
);
