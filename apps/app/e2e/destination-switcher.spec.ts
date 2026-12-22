import { expect, test } from "@playwright/test";

import en from "../src/i18n/locales/en.json";

// The picker leaves the URL at /. The static export serves index.html there.
const rootPath = "/";

test.use({ colorScheme: "light" });

test("switches from Cotijuba to Serra and reloads at the same URL", async ({
  page,
}) => {
  await page.goto(rootPath);
  const serra = page.getByRole("button", { name: "Serra", exact: true });
  const englishLabel = page.getByText(en.locales.en, { exact: true });
  const cardPaths = page.locator('a[href^="/en/widgets/"]');

  await expect(serra).toBeVisible({ timeout: 5_000 });
  await expect(englishLabel).toHaveCSS("color", "rgb(15, 81, 71)");
  await expect(cardPaths).toHaveCount(4);
  for (const id of ["local-services", "places", "tides", "transport"]) {
    await expect(
      cardPaths.and(page.locator(`[href="/en/widgets/${id}"]`)),
    ).toBeVisible();
  }

  await serra.click();

  const expectSerra = async () => {
    await expect(page).toHaveURL(rootPath);
    await expect(englishLabel).toHaveCSS("color", "rgb(47, 62, 104)");
    await expect(cardPaths).toHaveCount(3);
    for (const id of ["guides", "places", "trails"]) {
      await expect(
        cardPaths.and(page.locator(`[href="/en/widgets/${id}"]`)),
      ).toBeVisible();
    }
  };
  await expectSerra();

  const response = await page.reload();
  expect(response?.status()).toBe(200);
  await expectSerra();
});
