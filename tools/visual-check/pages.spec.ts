import { existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

import {
  assertNoVerticalScrollOverflow,
  growViewportToContent,
  settleRendering,
} from "./capture.mjs";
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

for (const { id, path, readySelector, heading } of PAGE_TARGETS) {
  test(`page: ${id}`, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(String(error)));

    const response = await page.goto(`${APP_ORIGIN}${path}`, {
      waitUntil: "load",
    });
    expect(response?.status(), `visual: ${id} served ${path}`).toBe(200);

    // Page-specific readiness, and no catch: a screen that never renders
    // must fail this test, not produce a viewport-sized baseline of the
    // empty shell. The h1 pins which page was captured.
    await page
      .locator(readySelector)
      .first()
      .waitFor({ state: "visible", timeout: 15_000 });
    await expect(
      page.getByRole("heading", { level: 1 }),
      `visual: ${id} rendered an unexpected page`,
    ).toHaveText(heading);

    if (pageErrors.length > 0) {
      throw new Error(`visual: ${id} raised — ${pageErrors.join("; ")}`);
    }

    // The export pins the document to the viewport and scrolls inside the
    // RN-web ScrollView, so `fullPage` alone would stop at the first
    // viewport. Grow the viewport (no app CSS is touched) until no vertical
    // scroller clips content; it throws if a scroller is clipped by the
    // app's own layout. A page with no scroller (root) is left as is.
    await growViewportToContent(page);

    // Final settling (fonts, images, scrollbars, mouse), then re-check that
    // nothing is clipped, right before the capture.
    await settleRendering(page);
    await assertNoVerticalScrollOverflow(page);

    await expect(page).toHaveScreenshot(["pages", `${id}.png`], {
      fullPage: true,
    });

    // A late runtime error must not hide behind a matching screenshot.
    expect(pageErrors, `visual: ${id} raised after capture`).toEqual([]);
  });
}
