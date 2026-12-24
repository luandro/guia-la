import { resolve } from "node:path";

import { defaultExclude, defineConfig } from "vitest/config";

import { testTimeoutFrom } from "./tools/test-timeout/test-timeout.ts";

// Workspace test config: three inline projects sharing this root config
// (including the @/ alias from apps/app/tsconfig.json paths). The app
// project only picks up pure-logic tests (state, i18n, config, metadata);
// component tests arrive with Phase 05's testing package.
export default defineConfig({
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "apps/app/src"),
      // Vitest cannot parse react-native's Flow sources. Alias the module to
      // its web build for every project, so a test (or a helper such as
      // renderWithTheme) can import @guia-la/ui without a per-file mock.
      "react-native": "react-native-web",
    },
  },
  test: {
    // Pins the host TZ to UTC (CI and server zone) for suites that use raw
    // Date; the helpers compute America/Belem explicitly (vitest.setup.ts).
    setupFiles: ["./vitest.setup.ts"],
    projects: [
      {
        test: {
          name: "packages",
          include: ["packages/*/**/*.{test,spec}.{ts,tsx}"],
          testTimeout: testTimeoutFrom(process.env, 5000),
          hookTimeout: testTimeoutFrom(process.env, 10000),
        },
      },
      {
        test: {
          name: "app",
          include: ["apps/app/src/**/*.{test,spec}.{ts,tsx}"],
          testTimeout: testTimeoutFrom(process.env, 5000),
          hookTimeout: testTimeoutFrom(process.env, 10000),
        },
      },
      {
        test: {
          name: "api",
          include: ["apps/api/**/*.{test,spec}.ts"],
          testTimeout: testTimeoutFrom(process.env, 5000),
          hookTimeout: testTimeoutFrom(process.env, 10000),
        },
      },
      {
        test: {
          name: "tools",
          include: ["tools/**/*.{test,spec}.ts", "scripts/**/*.{test,spec}.ts"],
          // The Playwright visual spec uses @playwright/test's runner; it is
          // not a vitest test (it needs the pinned browser and webServer).
          exclude: [...defaultExclude, "tools/visual-check/**"],
          // The scripts tests spawn the CLIs in child Node processes.
          testTimeout: testTimeoutFrom(process.env, 20_000),
          hookTimeout: testTimeoutFrom(process.env, 10_000),
        },
      },
    ],
  },
});
