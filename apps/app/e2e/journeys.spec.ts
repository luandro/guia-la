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

test("start: the language picker links every home page", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(copy.meta.homeTitle);
  await expect(
    page.getByRole("heading", { level: 1, name: copy.index.title }),
  ).toBeVisible();
  for (const locale of ["en", "pt-BR", "es", "fr", "nl", "de"]) {
    await expect(page.locator(`a[href="/${locale}"]`)).toHaveCount(1);
  }
});

test("start to home to list to detail and back", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("bottom-bar")).toHaveCount(0);
  await page.locator('a[href="/en"]').click();
  await expect(page).toHaveURL(/\/en$/);
  await expect(page.getByTestId("drawn-map")).toBeVisible();
  await expect(page.getByTestId("bar-today")).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.getByTestId("bar-places").click();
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
  // The home page keeps its card, hidden, under this page.
  await expect(
    page.getByText(first.content.summary).filter({ visible: true }),
  ).toHaveCount(1);
  await expect(
    page.getByText(copy.places.verifiedAt.split("{{date}}")[0]),
  ).toBeVisible();

  await page.getByText(copy.common.backToList).click();
  await expect(page).toHaveURL(/\/en\/places$/);
  // The stack navigator keeps the earlier list screen mounted under the detail.
  await expect(page.getByTestId("places-list").last()).toBeVisible();
});

test("home: the drawn map, its pins and the bottom bar fit a small phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/en");
  const map = page.getByTestId("drawn-map");
  await expect(map).toBeVisible();
  const box = (await map.boundingBox())!;
  expect(box.width).toBe(320);
  const pins = page.locator('[data-testid^="pin-"]');
  expect(await pins.count()).toBeGreaterThan(0);
  for (const pin of await pins.all()) {
    const at = (await pin.boundingBox())!;
    expect(at.x).toBeGreaterThanOrEqual(0);
    expect(at.x + at.width).toBeLessThanOrEqual(320);
    expect(at.y).toBeGreaterThanOrEqual(box.y);
  }
  // The bar has its own room under the page, whole on the screen.
  const bar = (await page.getByTestId("bottom-bar").boundingBox())!;
  const home = (await page.getByTestId("home").boundingBox())!;
  expect(home.y + home.height).toBeLessThanOrEqual(bar.y + 1);
  expect(bar.y + bar.height).toBeLessThanOrEqual(568);
  // Nothing makes the page itself wider than the phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});

test("place cards share one width, inside a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/en/places");
  const cards = page.locator('[data-testid^="place-"]');
  await expect(cards).toHaveCount(en.length);
  const strips = (await cards.all()).slice(1);
  const widths = await Promise.all(
    strips.map(async (card) => (await card.boundingBox())!.width),
  );
  expect(new Set(widths).size).toBe(1);
  expect(widths[0]).toBeGreaterThan(240);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});

test("places: search, one kind, and the same kind on the map", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  // The tile host is never asked by a test that isn't about the map.
  await page.route("https://tiles.openfreemap.org/**", (route) =>
    route.abort(),
  );
  await page.goto("/en/places");
  const cards = page.locator('[data-testid^="place-"]');
  await page.getByTestId("places-search").fill("northern tip");
  await expect(cards).toHaveCount(1);
  await page.getByTestId("places-search").fill("");
  await expect(cards).toHaveCount(en.length);

  await page.getByTestId("kind-stay").click();
  await expect(page).toHaveURL(/\/en\/places\?kind=stay$/);
  await expect(cards).toHaveCount(1);
  // A reload opens the same list.
  await page.reload();
  await expect(cards).toHaveCount(1);
  await page.getByTestId("map-link").click();
  await expect(page).toHaveURL(/\/en\/widgets\/places\?kind=stay$/);
  await expect(page.locator('[data-testid^="dot-"]')).toHaveCount(1);
  expect(errors).toEqual([]);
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

test("home kind tiles open the filtered list for each new kind", async ({
  page,
}) => {
  for (const kind of ["culture", "attraction", "service"]) {
    await page.goto("/en");
    await page.getByTestId(`kind-tile-${kind}`).click();
    await expect(page).toHaveURL(new RegExp(`/en/places\\?kind=${kind}$`));
    const cards = page.locator('[data-testid^="place-"]');
    expect(await cards.count()).toBeGreaterThan(0);
  }
});

test("place page sections and home kind tiles fit a 320 px phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/en");
  await expect(page.getByTestId("kind-tile-culture")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );

  await page.goto("/en/places/praia-da-ponta-norte");
  const ids = await page
    .locator(
      '[data-testid="section-about"], [data-testid="section-how-to-get-there"], [data-testid="section-offers"], [data-testid="section-tips"]',
    )
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-testid")));
  expect(ids).toEqual([
    "section-about",
    "section-how-to-get-there",
    "section-offers",
    "section-tips",
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );

  await page.goto("/en/places/praia-do-vento-leste");
  await expect(page.getByTestId("section-about")).toBeVisible();
  await expect(page.getByTestId("section-how-to-get-there")).toHaveCount(0);
  await expect(page.getByTestId("section-offers")).toHaveCount(0);
  await expect(page.getByTestId("section-tips")).toHaveCount(0);

  await page.goto("/en/places/casa-de-cultura-do-porto");
  await expect(page.getByTestId("section-tips")).toContainText(
    "Showing original",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
});
