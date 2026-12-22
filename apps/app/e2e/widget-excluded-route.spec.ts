import { expect, test } from "@playwright/test";

import copy from "../src/i18n/locales/en.json";

const routes = [
  { profile: "cotijuba-web", route: "/en/widgets/trails" },
  { profile: "serra-web", route: "/en/widgets/tides" },
] as const;

for (const { profile, route } of routes) {
  if (process.env.PLAYWRIGHT_WIDGET_PROFILE !== profile) continue;

  test(`${profile} renders the branded 404 at ${route}`, async ({
    page,
    baseURL,
  }) => {
    const requested = new URL(route, baseURL).href;
    const response = await page.goto(requested);
    expect(response?.status()).toBe(404);
    await expect(page).toHaveURL(requested);
    await expect(
      page.getByRole("heading", { level: 1, name: copy.notFound.title }),
    ).toBeVisible();
    await expect(page.getByText(copy.notFound.description)).toBeVisible();
    await page.getByText(copy.notFound.back, { exact: true }).click();
    await expect(page).toHaveURL(new URL("/", requested).href);
  });
}
