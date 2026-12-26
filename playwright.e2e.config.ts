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
 *
 * Against the real API (M2, M3): `PLAYWRIGHT_LOCAL_API=1 pnpm e2e` runs only
 * the boats spec and the whole visit (apps/app/e2e/*-local-api.spec.ts), on
 * their own port; a plain `pnpm e2e` runs them after the default specs. The
 * E2E server then starts the real API Worker in workerd (tools/local-api,
 * with a seeded local D1) and forwards /v1/* to it, so the browser reaches
 * the API on the export's origin. That project alone records video and
 * screenshots, and it writes its report and results to its own folders.
 * Without the variable nothing of this is used.
 */

// Scratch exports each run a dedicated spec. Default projects still use dist.
const flagshipRoot = process.env.PLAYWRIGHT_FLAGSHIP_EXPORT_ROOT;
const widgetRoot = process.env.PLAYWRIGHT_WIDGET_EXPORT_ROOT;
const switcherSpec = /destination-switcher\.spec\.ts$/;
const offlineSpec = /(?:offline|old-app-copy)\.spec\.ts$/;
const excludedRouteSpec = /widget-excluded-route\.spec\.ts$/;
// These journeys need the API: only the local-API run has it.
const localApi = process.env.PLAYWRIGHT_LOCAL_API === "1";
const localApiSpec = /-local-api\.spec\.ts$/;
const port = flagshipRoot ? 6108 : widgetRoot ? 6109 : localApi ? 6110 : 6107;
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
    [
      "html",
      {
        outputFolder: `test-report/playwright${localApi ? "-local-api" : ""}`,
        open: "never",
      },
    ],
  ],
  outputDir: `test-results/e2e${localApi ? "-local-api" : ""}`,
  use: {
    baseURL: ORIGIN,
    viewport: { width: 390, height: 844 },
    locale: "en-US",
    timezoneId: "America/Belem",
    trace: "retain-on-failure",
    // The offline worker answers requests before a test's own routes can, so
    // only its own spec lets it in.
    serviceWorkers: "block",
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
      : localApi
        ? [
            {
              name: "local-api",
              testMatch: localApiSpec,
              // A proof run is judged from its recording: this project only.
              use: {
                browserName: "chromium",
                video: "on",
                screenshot: "on",
                // A control that cannot be used fails here, not at the
                // journey's own three minutes.
                actionTimeout: 15_000,
              },
              // workerd answers slowly on a loaded machine; the app's own
              // read deadline is unaffected.
              timeout: 180_000,
              expect: { timeout: 15_000 },
            },
          ]
        : [
            {
              name: "chromium",
              testIgnore: [
                offlineSpec,
                /no-js\.spec\.ts/,
                switcherSpec,
                excludedRouteSpec,
                localApiSpec,
              ],
              use: { browserName: "chromium" },
            },
            {
              name: "chromium-offline",
              testMatch: offlineSpec,
              use: { browserName: "chromium", serviceWorkers: "allow" },
            },
            {
              name: "chromium-no-js",
              testMatch: /no-js\.spec\.ts/,
              use: { browserName: "chromium", javaScriptEnabled: false },
            },
          ],
  webServer: localApi
    ? {
        command: `node tools/story-server/story-server.mjs --root ${rootArgument} --port ${port} --host 127.0.0.1 --local-api`,
        // The control route answers 200 only once the API child runs: no
        // journey starts before the API does (a page would answer earlier).
        url: `${ORIGIN}/__e2e/local-api`,
        // Never reuse: a stale server would test an old export or an old API.
        reuseExistingServer: false,
        // Booting workerd and seeding it is slow on a loaded machine.
        timeout: 300_000,
        gracefulShutdown: { signal: "SIGTERM", timeout: 30_000 },
      }
    : {
        command: `node tools/story-server/story-server.mjs --root ${rootArgument} --port ${port} --host 127.0.0.1${fallbackArgument}`,
        url: `${ORIGIN}/index.html`,
        // Never reuse: a stale server on this port would test an old export.
        reuseExistingServer: false,
        timeout: 30_000,
      },
});
