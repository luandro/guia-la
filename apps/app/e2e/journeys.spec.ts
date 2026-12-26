import { expect, test } from "@playwright/test";

import { copy, placesFor } from "./support";

const en = placesFor("en");

test("runs in the destination's zone", async ({ page }) => {
  await page.goto("/");
  const zone = await page.evaluate(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  expect(zone).toBe("America/Belem");
});

test("home: language picker links every locale list", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(copy.meta.homeTitle);
  await expect(
    page.getByRole("heading", { level: 1, name: copy.index.title }),
  ).toBeVisible();
  for (const locale of ["en", "pt-BR", "es", "fr", "nl", "de"]) {
    await expect(page.locator(`a[href="/${locale}/places"]`)).toHaveCount(1);
  }
});

test("home to list to detail and back", async ({ page }) => {
  await page.goto("/");
  await page.locator('a[href="/en/places"]').click();
  await expect(page).toHaveURL(/\/en\/places$/);

  const list = page.getByTestId("places-list");
  await expect(list).toBeVisible();
  for (const place of en) {
    await expect(
      list.locator(`a[href="/en/places/${place.slug}"]`),
    ).toHaveCount(1);
    await expect(list).toContainText(place.content.name);
  }

  const first = en[0];
  await list.locator(`a[href="/en/places/${first.slug}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/en/places/${first.slug}$`));
  await expect(
    page.getByRole("heading", { level: 1, name: first.content.name }),
  ).toBeVisible();
  await expect(page.getByText(first.content.summary)).toBeVisible();
  await expect(
    page.getByText(copy.places.verifiedAt.split("{{date}}")[0]),
  ).toBeVisible();

  await page.getByText(copy.common.backToList).click();
  await expect(page).toHaveURL(/\/en\/places$/);
  // The stack navigator keeps the earlier list screen mounted under the detail.
  await expect(page.getByTestId("places-list").last()).toBeVisible();
});

test("place rows fill the list width, so dividers and tap areas line up", async ({
  page,
}) => {
  await page.goto("/en/places");
  const list = page.getByTestId("places-list");
  await expect(list).toBeVisible();
  const listWidth = (await list.boundingBox())?.width ?? 0;
  expect(listWidth).toBeGreaterThan(0);
  for (const place of en) {
    // The link is the tap area; its child draws the divider.
    const link = list.locator(`a[href="/en/places/${place.slug}"]`);
    for (const box of [link, link.locator("> *").first()]) {
      const width = (await box.boundingBox())?.width ?? 0;
      expect(Math.abs(width - listWidth), place.slug).toBeLessThanOrEqual(1);
    }
  }
});

test("every locale list renders all fixture places", async ({ page }) => {
  for (const locale of ["pt-BR", "es", "fr", "nl", "de"] as const) {
    await page.goto(`/${locale}/places`);
    const list = page.getByTestId("places-list");
    for (const place of placesFor(locale)) {
      await expect(list).toContainText(place.content.name);
    }
  }
});

test("unknown route shows the branded not-found with a way out", async ({
  page,
}) => {
  await page.goto("/+not-found");
  await expect(
    page.getByRole("heading", { level: 1, name: copy.notFound.title }),
  ).toBeVisible();
  await expect(page.getByText(copy.notFound.description)).toBeVisible();
  await page.getByText(copy.notFound.back).click();
  await expect(page).toHaveURL(/\/$/);
});

test("privacy: a small phone scrolls to its link on the home page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 480 });
  await page.goto("/");
  const link = page.getByRole("link", { name: copy.privacy.title });
  await expect(link).not.toBeInViewport();
  await page.mouse.move(180, 240);
  await page.mouse.wheel(0, 2000);
  await expect(link).toBeInViewport();
  await link.click();
  await expect(
    page.getByRole("heading", { level: 1, name: copy.privacy.title }),
  ).toBeVisible();
});
