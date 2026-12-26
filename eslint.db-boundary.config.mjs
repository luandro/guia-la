// `pnpm lint:db-boundary`: only db-boundary/no-raw-db, nothing else.
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

import dbBoundary from "./tools/eslint-rules/db-boundary.config.mjs";

export default defineConfig(
  globalIgnores([
    "**/node_modules/",
    "**/dist/",
    "**/coverage/",
    "**/.expo/",
    ".worktrees/",
    "apps/app/assets/",
    "apps/app/public/map/",
    "apps/app/.rnstorybook/storybook.requires.ts",
  ]),
  {
    files: ["**/*.{ts,tsx,mts,cts}"],
    languageOptions: { parser: tseslint.parser },
  },
  ...dbBoundary,
);
