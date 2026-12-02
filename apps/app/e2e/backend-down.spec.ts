import { expect, test, type Page } from "@playwright/test";
import { networkFail } from "@guia-la/testing";

import { LOAD_DEADLINE_MS } from "../src/state/journey";
import { BACKEND_DOWN_BUDGET_MS, placesFor } from "./support";

/**
 * Backend-down journeys. The app has no backend yet (fixtures are bundled;
 * a network source lands in Phase 07), so "down" is every request except
 * the page document itself failing through @guia-la/testing's networkFail.
 * The static HTML must still be useful, and nothing may spin forever.
 */

const en = placesFor("en");

async function failEverythingButTheDocument(page: Page, mode: "down" | "hang") {
  // One controller per test: a hanging request ends when its test ends.
  const aborter = new AbortController();
  test.info().annotations.push({ type: "mode", description: mode });
  page.once("close", () => aborter.abort());
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.resourceType() === "document") return route.continue();
    try {
      await networkFail(mode)(request.url(), { signal: aborter.signal });
    } catch {
      // down rejects at once; hang rejects when the test aborts it.
    }
    await route.abort("failed").catch(() => {});
  });
}

test("backend down: the list is useful within the 5 s budget", async ({
  page,
}) => {
  await failEverythingButTheDocument(page, "down");
  const started = Date.now();
  await page.goto("/en/places", { waitUntil: "domcontentloaded" });
  const list = page.getByTestId("places-list");
  await expect(list).toBeVisible({ timeout: BACKEND_DOWN_BUDGET_MS });
  for (const place of en) await expect(list).toContainText(place.content.name);
  expect(Date.now() - started).toBeLessThan(BACKEND_DOWN_BUDGET_MS);
});

test("offline after load: content stays and the offline hint appears", async ({
  page,
  context,
}) => {
  await page.goto("/en/places");
  await expect(page.getByTestId("places-list")).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText(/appear to be offline/)).toBeVisible({
    timeout: BACKEND_DOWN_BUDGET_MS,
  });
  await expect(page.getByTestId("places-list")).toContainText(
    en[0].content.name,
  );
});

test("hanging load: no unbounded spinner within the 8 s deadline", async ({
  page,
}) => {
  test.setTimeout(LOAD_DEADLINE_MS + 15_000);
  await failEverythingButTheDocument(page, "hang");
  await page.goto("/en/places", { waitUntil: "commit" });
  const list = page.getByTestId("places-list");
  await expect(list).toBeVisible({ timeout: LOAD_DEADLINE_MS });
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(list).toContainText(en[0].content.name);
});
