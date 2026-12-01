import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

import { storyRenderFailure } from "../a11y-check/story-render.mjs";

/**
 * Visual baselines (phase 03, task 9). One test per story, named by story id,
 * so a failure names the story directly. Collection reads the built
 * Storybook index once; the webServer in playwright.visual.config.ts serves
 * the same directory.
 *
 * Render checking reuses the a11y gate's pure predicate (story-render.mjs)
 * on the live page: an empty decorator wrapper is a failure, not a blank
 * baseline. The screenshot is of that wrapper — `#storybook-root` itself is
 * the shell, and an element capture includes tall matrices without clipping.
 */

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..", "..");
const indexPath = join(repoRoot, "apps/storybook/dist/index.json");

if (!existsSync(indexPath)) {
  throw new Error(
    `visual: no built Storybook at ${indexPath} (run pnpm storybook:build first)`,
  );
}

const index = JSON.parse(readFileSync(indexPath, "utf8")) as {
  entries: Record<string, { type: string; id: string }>;
};
const storyIds = Object.values(index.entries)
  .filter((entry) => entry.type === "story")
  .map((entry) => entry.id);

if (storyIds.length === 0) {
  throw new Error(`visual: ${indexPath} lists zero stories`);
}

// Tests are registered from the built index, so a story that discovery drops
// would leave its committed baseline unchecked. Check the other direction in
// both modes. Playwright's --update-snapshots never deletes files, so an
// orphan has to be removed by hand.
test("baseline set matches the story set", () => {
  const baselines = readdirSync(join(here, "__screenshots__")).filter((file) =>
    file.endsWith(".png"),
  );
  const storyIdSet = new Set(storyIds);
  const orphans = baselines.filter(
    (file) => !storyIdSet.has(file.replace(/\.png$/, "")),
  );

  expect(
    orphans,
    `visual: baseline(s) with no story: ${orphans.join(", ")}. ` +
      "--update-snapshots never deletes files; delete the PNG(s) by hand.",
  ).toEqual([]);
});

// Hide scrollbars without changing layout: `display: none` on the scrollbar
// pseudo-element removes it from the capture, while the content box stays
// identical to what a reviewer sees.
const HIDE_SCROLLBARS = `
  html, body, * {
    scrollbar-width: none !important;
    -ms-overflow-style: none !important;
  }
  html::-webkit-scrollbar, body::-webkit-scrollbar, *::-webkit-scrollbar {
    display: none !important;
    width: 0 !important;
    height: 0 !important;
  }
`;

for (const id of storyIds) {
  test(id, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(String(error)));

    await page.goto(`iframe.html?id=${encodeURIComponent(id)}&viewMode=story`, {
      // Bounded readiness: the explicit story-content wait below replaces
      // networkidle, which never settles on a page with a polling request.
      waitUntil: "load",
    });

    const wrapper = page.locator("#storybook-root > :first-child");

    // Wait for story *content*, not the iframe shell. Same predicate as the
    // a11y gate: the decorator wrapper must have at least one child.
    await page
      .waitForFunction(
        () => {
          const root = document.getElementById("storybook-root");
          const element = root?.firstElementChild;
          return Boolean(element && element.childElementCount > 0);
        },
        undefined,
        { timeout: 15_000 },
      )
      .catch(() => {});

    const state = await page.evaluate(() => {
      const root = document.getElementById("storybook-root");
      return {
        documentClasses: document.documentElement.className,
        bodyClasses: document.body.className,
        root: root
          ? {
              firstChildElementCount:
                root.firstElementChild?.childElementCount ?? 0,
            }
          : null,
      };
    });

    const failure = storyRenderFailure({ pageErrors, ...state });
    if (failure) {
      throw new Error(`visual: ${id} did not render — ${failure}`);
    }
    if ((await wrapper.evaluate((element) => element.childElementCount)) <= 0) {
      throw new Error(
        `visual: ${id} did not render — theme decorator wrapper has no children`,
      );
    }

    // Determinism: fonts and decoded images must be settled before the
    // screenshot, otherwise the baseline records whichever finished first.
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        Array.from(document.images).map((image) =>
          image.decode().catch(() => {}),
        ),
      );
    });

    await page.addStyleTag({ content: HIDE_SCROLLBARS });
    await page.mouse.move(0, 0);

    await expect(wrapper).toHaveScreenshot(`${id}.png`);
  });
}
