import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";

import { expect, test } from "@playwright/test";

import { copy, placesFor } from "./support";

/**
 * The site as the launch prepares it: the export without the router's own
 * files, served by the same Worker as the API. The other specs open the export
 * itself, so only this one notices a file the launch leaves out.
 */

let launch: ChildProcess;
let origin: string;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  launch = spawn("pnpm", ["launch:local"], {
    cwd: join(__dirname, "../../.."),
    stdio: ["ignore", "pipe", "inherit"],
    // Its own process group, so that stopping it stops all it started.
    detached: true,
  });
  origin = await new Promise((resolve, reject) => {
    let log = "";
    launch.stdout?.on("data", (chunk) => {
      log += chunk;
      const found = /answer on (http:\S+)/.exec(log)?.[1];
      if (found) resolve(found);
    });
    launch.once("exit", () => reject(new Error(`launch:local ended: ${log}`)));
  });
});
test.afterAll(() => {
  if (launch?.pid && launch.exitCode === null) {
    process.kill(-launch.pid, "SIGTERM");
  }
});

test("a place page opens and works on the launch build", async ({ page }) => {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) {
      problems.push(`${response.status()} ${response.url()}`);
    }
  });
  const [place] = placesFor("en");
  if (!place) throw new Error("the fixtures have places");
  const title = page.getByRole("heading", {
    level: 1,
    name: place.content.name,
  });

  // Straight to the page, as from a shared link.
  await page.goto(`${origin}/en/places/${place.slug}`);
  await page.waitForLoadState("networkidle");
  await expect(title).toBeVisible();
  expect(problems).toEqual([]);

  // Then to the list and back again, which only the page's own code can do.
  await page.getByText(copy.common.backToList).click();
  await expect(page).toHaveURL(/\/en\/places$/);
  await page
    .getByTestId("places-list")
    .last()
    .locator(`a[href="/en/places/${place.slug}"]`)
    .click();
  await expect(page).toHaveURL(new RegExp(`/en/places/${place.slug}$`));
  await expect(title.last()).toBeVisible();
  expect(problems).toEqual([]);
});
