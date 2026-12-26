// The guide without a connection, in a real browser with the real worker.
// Each test runs its own copy of the site and then shuts it down: the phone
// has no signal, and nothing can answer by accident. The tile host is a
// stand-in, because CI must not depend on the real one.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import { copy as appCopy, logPageOnFailure, placesFor } from "./support";

test.afterEach(logPageOnFailure);

const catalog = JSON.parse(
  readFileSync(
    join(__dirname, "../../../packages/widgets/places/locales/en.json"),
    "utf8",
  ),
) as {
  widgets: {
    places: Record<
      "mapTitle" | "mapHint" | "mapOffline" | "save" | "saveAgain" | "open",
      string
    >;
  };
};
const copy = catalog.widgets.places;
const [first, second] = placesFor("en");

const TILES = "https://tiles.openfreemap.org";
const STYLE = {
  version: 8,
  sprite: `${TILES}/sprites/test`,
  sources: { sea: { type: "raster", tileSize: 256, url: `${TILES}/planet` } },
  layers: [{ id: "sea", type: "raster", source: "sea" }],
};
// One pixel of water, #5ba6c8.
const TILE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGOIXnYCAAMpAcqZ9QIyAAAAAElFTkSuQmCC",
  "base64",
);

/** A stand-in for the tile host: what it was asked for, and an off switch. */
async function tileHost(context: BrowserContext) {
  const asked: string[] = [];
  let up = true;
  await context.route(`${TILES}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    if (!up) return route.abort();
    asked.push(pathname);
    const headers = { "Access-Control-Allow-Origin": "*" };
    if (pathname === "/styles/liberty") {
      return route.fulfill({ json: STYLE, headers });
    }
    if (pathname === "/planet") {
      const tiles = [`${TILES}/planet/v1/{z}/{x}/{y}.png`];
      return route.fulfill({ json: { tiles, maxzoom: 14 }, headers });
    }
    if (pathname.endsWith(".json")) return route.fulfill({ json: {}, headers });
    return route.fulfill({ body: TILE, contentType: "image/png", headers });
  });
  return { asked, stop: () => (up = false) };
}

/** This test's own copy of the site, on a free port; close() ends it. */
async function site() {
  const server = spawn(
    process.execPath,
    [
      join(__dirname, "../../../tools/story-server/story-server.mjs"),
      ...["--root", join(__dirname, "../dist"), "--port", "0"],
      "--not-found-fallback",
    ],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  const [line] = (await once(server.stdout, "data")) as [Buffer];
  const url = /http:\S+/.exec(line.toString())?.[0];
  if (!url) throw new Error(`the site did not start: ${line.toString()}`);
  return {
    url,
    close: async () => {
      // At once: a polite stop would first wait for the browser's own open
      // connections, which a lost signal never does.
      const gone = once(server, "exit");
      server.kill("SIGKILL");
      await gone;
    },
  };
}

/** Wait until the worker holds the guide's pages in this language. */
async function pagesSaved(page: Page, path: string) {
  await expect
    .poll(() =>
      page.evaluate(async (wanted) => {
        const hit = await caches.match(wanted);
        return hit !== undefined && navigator.serviceWorker.controller !== null;
      }, path),
    )
    .toBe(true);
}

test("one visit keeps the whole guide readable without signal", async ({
  page,
}) => {
  const host = await site();
  await page.goto(`${host.url}/en/places`);
  await pagesSaved(page, `/en/places/${second!.slug}`);
  await host.close();

  // A page this phone never opened, from a cold start.
  await page.goto(`${host.url}/en/places/${second!.slug}`);
  await expect(
    page.getByRole("heading", { level: 1, name: second!.content.name }),
  ).toBeVisible();
  await page.getByText(appCopy.common.backToList).click();
  await page
    .getByTestId("places-list")
    .last()
    .locator(`a[href="/en/places/${first!.slug}"]`)
    .click();
  await expect(
    page.getByRole("heading", { level: 1, name: first!.content.name }),
  ).toBeVisible();
});

test("a language that was not saved leads to the ones there are", async ({
  page,
}) => {
  const host = await site();
  await page.goto(`${host.url}/en/places`);
  await pagesSaved(page, "/en/places");
  await host.close();
  await page.goto(`${host.url}/nl/places`);
  await expect(
    page.getByRole("heading", { level: 1, name: appCopy.index.title }),
  ).toBeVisible();
});

test("Save for offline keeps the real map, and only when pressed", async ({
  page,
  context,
}) => {
  const tiles = await tileHost(context);
  const host = await site();
  await page.goto(`${host.url}/en/places`);
  await pagesSaved(page, "/en/places");
  expect(tiles.asked).toEqual([]);

  await page.getByRole("button", { name: copy.save }).click();
  await expect(page.getByRole("button", { name: copy.saveAgain })).toBeVisible({
    timeout: 30_000,
  });
  const saved = tiles.asked.filter((path) => path.startsWith("/planet/v1/"));
  expect(saved.length).toBeGreaterThan(50);
  expect(saved.length).toBeLessThan(300);

  await host.close();
  tiles.stop();
  await page.goto(`${host.url}/en/widgets/places`);
  const pin = page.getByRole("button", {
    name: first!.content.name,
    exact: true,
  });
  await expect(pin).toBeVisible();
  // The tile's own color on the canvas: the saved map was really drawn.
  await expect
    .poll(async () => {
      const shot = await page
        .getByRole("region")
        .locator("canvas")
        .screenshot();
      return page.evaluate(async (base64) => {
        const image = new Image();
        image.src = `data:image/png;base64,${base64}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        const context2d = canvas.getContext("2d")!;
        context2d.drawImage(image, 10, 10, 1, 1, 0, 0, 1, 1);
        return [...context2d.getImageData(0, 0, 1, 1).data];
      }, shot.toString("base64"));
    })
    .toEqual([0x5b, 0xa6, 0xc8, 255]);
  await expect(page.getByText(copy.mapHint)).toBeVisible();
  await expect(page.getByText(copy.mapOffline)).toHaveCount(0);
});
