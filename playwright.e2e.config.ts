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

// Set this only for a flagship scratch export. Default projects still use dist.
const flagshipRoot = process.env.PLAYWRIGHT_FLAGSHIP_EXPORT_ROOT;
const switcherSpec = /destination-switcher\.spec\.ts$/;
const port = flagshipRoot ? 6108 : 6107;
const ORIGIN = `http://127.0.0.1:${port}`;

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
    : [
        {
          name: "chromium",
          testIgnore: [/no-js\.spec\.ts/, switcherSpec],
          use: { browserName: "chromium" },
        },
        {
          name: "chromium-no-js",
          testMatch: /no-js\.spec\.ts/,
          use: { browserName: "chromium", javaScriptEnabled: false },
        },
      ],
  webServer: {
    command: flagshipRoot
      ? 'node tools/story-server/story-server.mjs --root "$PLAYWRIGHT_FLAGSHIP_EXPORT_ROOT" --port 6108 --host 127.0.0.1'
      : "node tools/story-server/story-server.mjs --root apps/app/dist --port 6107 --host 127.0.0.1",
    url: `${ORIGIN}/index.html`,
    // Never reuse: a stale server on this port would test an old export.
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
