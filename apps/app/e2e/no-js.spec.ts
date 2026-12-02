import { expect, test } from "@playwright/test";

import { copy, placesFor } from "./support";

/** JavaScript disabled: the raw HTML alone must carry the journey. */

const en = placesFor("en");

test("home: title and every locale link in raw HTML", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(copy.meta.homeTitle);
  for (const locale of ["en", "pt-BR", "es", "fr", "nl", "de"]) {
    await expect(page.locator(`a[href="/${locale}/places"]`)).toHaveCount(1);
  }
});

test("list: every place name and detail link in raw HTML", async ({ page }) => {
  await page.goto("/en/places");
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  for (const place of en) {
    await expect(
      page.locator(`a[href="/en/places/${place.slug}"]`),
    ).toHaveCount(1);
    await expect(page.locator("body")).toContainText(place.content.name);
  }
});

test("detail: name and summary in raw HTML", async ({ page }) => {
  const first = en[0];
  await page.goto(`/en/places/${first.slug}`);
  await expect(page.locator("h1")).toHaveText(first.content.name);
  await expect(page.locator("body")).toContainText(first.content.summary);
});
