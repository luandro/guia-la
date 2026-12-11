import { defineConfig } from "@playwright/test";

import { APP_ORIGIN } from "./tools/visual-check/page-targets.mjs";

/**
 * Visual-diff baseline gate (phase 03, task 9; key app pages added in phase
 * 05, task 6). Runs only inside the pinned Playwright container via
 * `pnpm visual` / `pnpm visual:update` — see tools/visual-check/README.md
 * and docs/quality/visual.md for the policy.
 *
 * One worker, no retries and no parallelism: every story and page is
 * captured in a fresh page from the same locally served builds, so
 * baselines cannot depend on concurrent render ordering.
 *
 * Two static servers: the built Storybook on ORIGIN and the exported app on
 * APP_ORIGIN. `scripts/visual.sh` builds both before Playwright starts.
 */

const ORIGIN = "http://127.0.0.1:6106";

export default defineConfig({
  testDir: "tools/visual-check",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  outputDir: "test-results/visual",
  snapshotPathTemplate: "{testDir}/__screenshots__/{arg}{ext}",
  use: {
    baseURL: ORIGIN,
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    reducedMotion: "reduce",
    colorScheme: "light",
    locale: "en-US",
    timezoneId: "UTC",
  },
  expect: {
    toHaveScreenshot: {
      threshold: 0.2,
      maxDiffPixels: 0,
      animations: "disabled",
      caret: "hide",
    },
  },
  projects: [{ name: "chromium", use: { browserName: "chromium" } }],
  webServer: [
    {
      command:
        "node tools/story-server/story-server.mjs --root apps/storybook/dist --port 6106 --host 127.0.0.1",
      url: `${ORIGIN}/index.json`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command:
        "node tools/story-server/story-server.mjs --root apps/app/dist --port 6107 --host 127.0.0.1",
      url: `${APP_ORIGIN}/`,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
});
