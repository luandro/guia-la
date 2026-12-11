import { expect, test, type Page } from "@playwright/test";
import { networkFail } from "@guia-la/testing";

import { LOAD_DEADLINE_MS } from "../src/state/journey";
import { BACKEND_DOWN_BUDGET_MS, copy, placesFor } from "./support";

/**
 * Backend-down journeys, scoped honestly.
 *
 * The app makes no data request today: fixtures are bundled and seed the
 * journey state synchronously (use-destination.ts), and a network source
 * arrives with Phase 07. So there is nothing for a "backend" to fail. Two
 * kinds of test follow:
 *
 * 1. "server-rendered list without JS assets": every non-document request
 *    (the Expo JavaScript, CSS, fonts) fails or hangs through
 *    @guia-la/testing's networkFail, so React never hydrates. These prove
 *    the exported HTML is useful on its own. They say nothing about the
 *    hydrated loading deadline.
 * 2. "hydrated": the JavaScript loads and hydrates, then the network goes
 *    away. It asserts what the user sees after the deadline has passed. It
 *    cannot detect an uncleared deadline timer (the reducer ignores a late
 *    deadlineExceeded once the state is loaded); timer clearing is covered by
 *    apps/app/src/hooks/use-destination.test.ts.
 *
 * Not testable yet, recorded as a pending trap in
 * docs/features/phase-05-tests/plan.md (05-4 notes): a load that actually
 * hangs and ends in the timeout error view at LOAD_DEADLINE_MS. That path
 * needs a network-backed source; until Phase 07 it is covered only by the
 * fake-timer trap packages/testing/regressions/legacy-60-spinner.test.ts.
 */

const en = placesFor("en");
let aborter = new AbortController();

test.beforeEach(() => {
  aborter = new AbortController();
});

// Release hung routes so the worker and the trace stop cleanly.
test.afterEach(async ({ page }) => {
  aborter.abort();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

async function failEverythingButTheDocument(page: Page, mode: "down" | "hang") {
  const signal = aborter.signal;
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (request.resourceType() === "document") return route.continue();
    try {
      await networkFail(mode)(request.url(), { signal });
    } catch {
      // down rejects at once; hang rejects when the test aborts it.
    }
    await route.abort("failed").catch(() => {});
  });
}

test("server-rendered list without JS assets: assets fail, useful within the 5 s budget", async ({
  page,
}) => {
  await failEverythingButTheDocument(page, "down");
  const started = performance.now();
  await page.goto("/en/places", {
    waitUntil: "domcontentloaded",
    timeout: BACKEND_DOWN_BUDGET_MS,
  });
  const list = page.getByTestId("places-list");
  await expect(list).toBeVisible({ timeout: BACKEND_DOWN_BUDGET_MS });
  const text = await list.innerText();
  for (const place of en) expect(text).toContain(place.content.name);
  expect(performance.now() - started).toBeLessThan(BACKEND_DOWN_BUDGET_MS);
});

test("server-rendered list without JS assets: assets hang, the list is still visible", async ({
  page,
}) => {
  await failEverythingButTheDocument(page, "hang");
  await page.goto("/en/places", {
    waitUntil: "commit",
    timeout: BACKEND_DOWN_BUDGET_MS,
  });
  const list = page.getByTestId("places-list");
  await expect(list).toBeVisible({ timeout: BACKEND_DOWN_BUDGET_MS });
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  expect(await list.innerText()).toContain(en[0].content.name);
});

test("hydrated: offline after load keeps the list and shows the hint", async ({
  page,
  context,
}) => {
  await page.goto("/en/places");
  await context.setOffline(true);
  await expect(page.getByText(copy.common.offlineHint)).toBeVisible({
    timeout: BACKEND_DOWN_BUDGET_MS,
  });
  await expect(page.getByTestId("places-list")).toContainText(
    en[0].content.name,
  );
});

test("hydrated: no spinner or error view appears after the 8 s load deadline", async ({
  page,
  context,
}) => {
  test.setTimeout(LOAD_DEADLINE_MS + 20_000);
  await page.goto("/en/places");
  // The hint only appears once React hydrated and its listeners are live.
  await context.setOffline(true);
  await expect(page.getByText(copy.common.offlineHint)).toBeVisible({
    timeout: BACKEND_DOWN_BUDGET_MS,
  });
  // Wait out the app's own deadline plus margin, then assert the user still
  // sees the list: no spinner or error view after the deadline. Timer
  // clearing is covered by apps/app/src/hooks/use-destination.test.ts.
  await page.waitForTimeout(LOAD_DEADLINE_MS + 1_500);
  await expect(page.getByTestId("places-list")).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(page.getByText(copy.places.errorTitle)).toHaveCount(0);
  await expect(page.getByText(copy.places.timeout)).toHaveCount(0);
});
