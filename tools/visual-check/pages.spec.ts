import { existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

import { settleRendering } from "./capture.mjs";
import { APP_ORIGIN, PAGE_TARGETS } from "./page-targets.mjs";

/**
 * Visual baselines for the key app pages (phase 05, task 6): the root
 * locale picker, one places list and one place detail, captured from the
 * static export in the same pinned Chromium suite as the stories.
 *
 * The story set proves primitives and patterns; this proves a real routed
 * page — document shell, layout container, list rows and detail header —
 * with the same thresholds and the same "compare never writes" rule.
 * Baselines live under `__screenshots__/pages/` so they cannot collide with
 * the story baselines, which this PR must not touch.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");
const appIndexPath = join(repoRoot, "apps/app/dist/index.html");

if (!existsSync(appIndexPath)) {
  throw new Error(
    `visual: no built app export at ${appIndexPath} (run pnpm export:web first)`,
  );
}

// A page that disappears from the export must fail loudly, not silently
// lose its baseline: the expected set is the target list. Playwright's
// --update-snapshots never deletes files, so remove an orphan by hand.
test("page baseline set matches the page target set", () => {
  const baselinesDir = join(here, "__screenshots__", "pages");
  const baselines = existsSync(baselinesDir)
    ? readdirSync(baselinesDir).filter((file) => file.endsWith(".png"))
    : [];
  const expected = new Set(PAGE_TARGETS.map(({ id }) => `${id}.png`));
  const orphans = baselines.filter((file) => !expected.has(file));

  expect(
    orphans,
    `visual: page baseline(s) with no target: ${orphans.join(", ")}. ` +
      "--update-snapshots never deletes files; delete the PNG(s) by hand.",
  ).toEqual([]);
});

for (const { id, path } of PAGE_TARGETS) {
  test(`page: ${id}`, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(String(error)));

    const response = await page.goto(`${APP_ORIGIN}${path}`, {
      waitUntil: "load",
    });
    expect(response?.status(), `visual: ${id} served ${path}`).toBe(200);

    // Same bounded readiness as the story spec: wait for rendered content,
    // not for the shell, so a crashed page cannot produce a blank baseline.
    await page
      .waitForFunction(
        () => {
          const root = document.getElementById("root");
          const element = root?.firstElementChild;
          return Boolean(element && element.childElementCount > 0);
        },
        undefined,
        { timeout: 15_000 },
      )
      .catch(() => {});

    const state = await page.evaluate(() => {
      const root = document.getElementById("root");
      return {
        firstChildElementCount: root?.firstElementChild?.childElementCount ?? 0,
        headings: document.querySelectorAll("h1").length,
      };
    });
    if (pageErrors.length > 0) {
      throw new Error(`visual: ${id} raised — ${pageErrors.join("; ")}`);
    }
    if (state.firstChildElementCount <= 0 || state.headings === 0) {
      throw new Error(
        `visual: ${id} did not render — root children: ${state.firstChildElementCount}, h1: ${state.headings}`,
      );
    }

    await settleRendering(page);

    // Full page on purpose: a list or a detail page can grow past the
    // 390x844 viewport, and a change below the fold is still a regression.
    await expect(page).toHaveScreenshot(["pages", `${id}.png`], {
      fullPage: true,
    });
  });
}
