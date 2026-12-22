import { defineConfig } from "@playwright/test";

/**
 * Web E2E gate (phase 05, PR 05-4). Serves the static export in
 * apps/app/dist (run `pnpm export:web` first, then `pnpm e2e`) with the
 * shared tools/story-server and drives it in Chromium.
 *
 * Two projects: "chromium" (JavaScript on) and "chromium-no-js" (JavaScript
 * off, raw HTML only; it catches content that exists only after hydration).
 * Both run with the destination's zone, America/Belem (UTC-3, no DST).
 *
 * Reports (PR 05-11): list for the log, HTML for the CI artifact.
 */

// Scratch exports each run a dedicated spec. Default projects still use dist.
const flagshipRoot = process.env.PLAYWRIGHT_FLAGSHIP_EXPORT_ROOT;
const widgetRoot = process.env.PLAYWRIGHT_WIDGET_EXPORT_ROOT;
const switcherSpec = /destination-switcher\.spec\.ts$/;
const excludedRouteSpec = /widget-excluded-route\.spec\.ts$/;
const port = flagshipRoot ? 6108 : widgetRoot ? 6109 : 6107;
const ORIGIN = `http://127.0.0.1:${port}`;
const rootArgument = flagshipRoot
  ? '"$PLAYWRIGHT_FLAGSHIP_EXPORT_ROOT"'
  : widgetRoot
    ? '"$PLAYWRIGHT_WIDGET_EXPORT_ROOT"'
    : "apps/app/dist";
const fallbackArgument =
  widgetRoot &&
  !flagshipRoot &&
  process.env.PLAYWRIGHT_NOT_FOUND_FALLBACK === "1"
    ? " --not-found-fallback"
    : "";

export default defineConfig({
  testDir: "apps/app/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [
    ["list"],
    ["html", { outputFolder: "test-report/playwright", open: "never" }],
  ],
  outputDir: "test-results/e2e",
  use: {
    baseURL: ORIGIN,
    viewport: { width: 390, height: 844 },
    locale: "en-US",
    timezoneId: "America/Belem",
    trace: "retain-on-failure",
  },
  projects: flagshipRoot
    ? [
        {
          name: "flagship-switcher",
          testMatch: switcherSpec,
          use: { browserName: "chromium" },
        },
      ]
    : widgetRoot
      ? [
          {
            name: "widget-excluded-route",
            testMatch: excludedRouteSpec,
            use: { browserName: "chromium" },
          },
        ]
      : [
          {
            name: "chromium",
            testIgnore: [/no-js\.spec\.ts/, switcherSpec, excludedRouteSpec],
            use: { browserName: "chromium" },
          },
          {
            name: "chromium-no-js",
            testMatch: /no-js\.spec\.ts/,
            use: { browserName: "chromium", javaScriptEnabled: false },
          },
        ],
  webServer: {
    command: `node tools/story-server/story-server.mjs --root ${rootArgument} --port ${port} --host 127.0.0.1${fallbackArgument}`,
    url: `${ORIGIN}/index.html`,
    // Never reuse: a stale server on this port would test an old export.
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
