// The map screen in a real browser. The tile host is never asked: CI must not
// depend on it, so each test answers for it (a plain sea) or refuses.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { placesFor } from "./support";

const catalog = JSON.parse(
  readFileSync(
    join(__dirname, "../../../packages/widgets/places/locales/en.json"),
    "utf8",
  ),
) as {
  widgets: {
    places: Record<
      "mapTitle" | "mapOffline" | "mapUnavailable" | "open",
      string
    >;
  };
};
const copy = catalog.widgets.places;
const places = placesFor("en");
const TILES = "https://tiles.openfreemap.org/**";
const SEA = {
  version: 8,
  sources: {},
  layers: [
    { id: "sea", type: "background", paint: { "background-color": "#a8cfe0" } },
  ],
};

/** Page errors, and any request that leaves the site and the tile host. */
function watch(page: Page) {
  const errors: string[] = [];
  const strangers: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("request", (request) => {
    const { hostname, protocol } = new URL(request.url());
    if (!/^https?:$/.test(protocol)) return;
    if (!["127.0.0.1", "tiles.openfreemap.org"].includes(hostname)) {
      strangers.push(request.url());
    }
  });
  return { errors, strangers };
}

test("every place is a pin that opens its page", async ({ page }) => {
  const { errors, strangers } = watch(page);
  await page.route(TILES, (route) => route.fulfill({ json: SEA }));
  await page.goto("/en/places");
  await page.getByTestId("places-list").getByTestId("map-link").click();
  await expect(
    page.getByRole("heading", { name: copy.mapTitle }),
  ).toBeVisible();

  for (const { content } of places) {
    await expect(
      page.getByRole("button", { name: content.name, exact: true }),
    ).toBeAttached();
  }
  const { slug, content } = places[0]!;
  await page.getByRole("button", { name: content.name, exact: true }).click();
  const card = page.getByTestId("places-map-card");
  await expect(card).toContainText(content.name);
  await card.getByText(copy.open).click();
  await expect(page).toHaveURL(new RegExp(`/en/places/${slug}$`));

  expect(errors).toEqual([]);
  expect(strangers).toEqual([]);
});

test("the pins still work when the map cannot load", async ({ page }) => {
  await page.route(TILES, (route) => route.abort());
  await page.goto("/en/widgets/places");
  await expect(page.getByText(copy.mapOffline)).toBeVisible();
  const { content } = places[1]!;
  await page.getByRole("button", { name: content.name, exact: true }).click();
  await expect(page.getByTestId("places-map-card")).toContainText(content.name);
});

test("a browser that cannot draw a map gets the list", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto("/en/widgets/places");
  await expect(page.getByText(copy.mapUnavailable)).toBeVisible();
  for (const { content } of places) {
    await expect(
      page.getByTestId("places-map-list").getByText(content.name),
    ).toBeVisible();
  }
});
