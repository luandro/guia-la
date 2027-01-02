// A place's photos lie in a strip that is as wide as the page's column.
//
// Failure class served: the strip takes its width from the photo's file, so a
// large photo fills the whole screen and pushes the place's name and text away.
import { expect, test } from "@playwright/test";

import { logPageOnFailure, placesFor } from "./support";

test.afterEach(logPageOnFailure);

// The sizes of the files, not of the boxes: both wider than any column here.
const photos = [
  { file: "large-tall.jpg", width: 1200, height: 1600 },
  { file: "large-wide.jpg", width: 1600, height: 1200 },
].map((photo) => ({
  ...photo,
  alt: { en: "An invented photo" },
  credit: "Invented Name",
  license: "CC0 1.0",
  checkedAt: "2026-12-20",
}));

for (const viewport of [
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
]) {
  test(`at ${viewport.width} px a large photo is as wide as its strip`, async ({
    page,
  }) => {
    const place = placesFor("en")[0]!;
    // The made-up places have no photos, so the page's code gets two here.
    let added = 0;
    await page.route("**/_expo/static/js/**", async (route) => {
      const response = await route.fetch();
      const code = await response.text();
      const slug = `slug:"${place.slug}",`;
      if (!code.includes(slug)) return route.fulfill({ response });
      added += 1;
      return route.fulfill({
        response,
        body: code.replace(slug, `photos:${JSON.stringify(photos)},${slug}`),
      });
    });
    await page.route("**/photos/*.jpg", (route) => {
      const photo = photos.find(({ file }) =>
        route.request().url().endsWith(file),
      );
      if (!photo) return route.abort();
      return route.fulfill({
        contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="${photo.width}" height="${photo.height}"><rect width="100%" height="100%" fill="teal"/></svg>`,
      });
    });
    await page.setViewportSize(viewport);
    await page.goto(`/en/places/${place.slug}`);

    const strip = page.getByTestId("place-photos");
    await expect(strip).toBeVisible({ timeout: 20_000 });
    expect(added, "the place got its photos").toBe(1);
    await expect(strip.locator("img")).toHaveCount(photos.length);
    const boxes = () =>
      strip.evaluate((element) => {
        const own = element.getBoundingClientRect();
        const column = element.closest('[data-testid="place-cover"]')!;
        return {
          column: Math.round(column.getBoundingClientRect().width),
          strip: Math.round(own.width),
          photos: [...element.querySelectorAll("img")].map((image) => {
            const box = image.getBoundingClientRect();
            return {
              left: Math.round(box.left - own.left),
              width: Math.round(box.width),
            };
          }),
        };
      });

    // Each photo fills the strip, and the next one waits beside it.
    const { column, strip: wide, photos: drawn } = await boxes();
    expect(column).toBeLessThanOrEqual(viewport.width);
    expect(wide).toBe(column);
    expect(drawn).toEqual([
      { left: 0, width: wide },
      { left: wide, width: wide },
    ]);
    // The name is on the first screen.
    await expect(
      page.getByRole("heading", { level: 1, name: place.content.name }),
    ).toBeInViewport();

    // A scroll that stops short of the second photo still settles on it.
    await strip.evaluate((element) => {
      element.style.scrollBehavior = "auto";
      element.scrollLeft = element.clientWidth * 0.8;
    });
    await expect
      .poll(async () => (await boxes()).photos.map(({ left }) => left))
      .toEqual([-wide, 0]);
  });
}
