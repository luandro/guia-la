import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { loadFixture } from "@guia-la/testing";

import {
  syntheticRows,
  SYNTHETIC_ROUTES,
  SYNTHETIC_SOURCE,
} from "../../../tools/local-api/synthetic-seed";
import { copy, placesFor } from "./support";

const locales = ["en", "pt-BR", "es", "fr", "nl", "de"] as const;
const destination = loadFixture("cotijuba", "destination");
const seed = syntheticRows(new Date());
const widgetCopy = (widget: string) =>
  JSON.parse(
    readFileSync(
      join(__dirname, `../../../packages/widgets/${widget}/locales/en.json`),
      "utf8",
    ),
  ).widgets[widget];
const boats = widgetCopy("transport");
const tides = widgetCopy("tides");

async function shot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await info.attach(name, { path, contentType: "image/png" });
}

test.skip(process.env.PLAYWRIGHT_LOCAL_API !== "1", "Requires the local API");
test.use({ viewport: { width: 390, height: 844 }, video: "on" });
test.setTimeout(180_000);

test("Cotijuba visitor proof", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto("/");
  for (const locale of locales)
    await expect(page.locator(`a[href="/${locale}/places"]`)).toHaveCount(1);
  await shot(page, info, "01-languages");
  await page.locator('a[href="/en/places"]').click();
  const list = page.getByTestId("places-list").last();
  await expect(list).toBeVisible();
  const first = placesFor("en")[0];
  await expect(list).toContainText(first.content.name);
  await shot(page, info, "02-places");
  await list.locator(`a[href="/en/places/${first.slug}"]`).click();
  await expect(
    page.getByRole("heading", { level: 1, name: first.content.name }),
  ).toBeVisible();
  await shot(page, info, "03-place-detail");
  await page.getByText(copy.common.backToList).click();
  await expect(page.getByTestId("places-list").last()).toBeVisible();
  await shot(page, info, "04-places-back");
  await page.goto("/en/widgets/transport");
  await expect(
    page.getByRole("heading", { level: 2, name: boats.schedules.heading }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(
    page
      .getByText(boats.next.heading)
      .or(page.getByText(boats.next.noneToday))
      .first(),
  ).toBeVisible();
  const routeNames = SYNTHETIC_ROUTES.map(({ from, to }) =>
    boats.route.replace("{{from}}", from).replace("{{to}}", to),
  );
  for (const name of routeNames)
    await expect(
      page.getByRole("button", { name: new RegExp(name) }).first(),
    ).toBeVisible();
  await expect(
    page.getByText(SYNTHETIC_SOURCE, { exact: false }).first(),
  ).toBeVisible();
  await shot(page, info, "05-boats");
  await page
    .getByRole("button", { name: new RegExp(routeNames[0]) })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { level: 2, name: boats.detail.heading }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { level: 3 })).toHaveCount(7);
  await shot(page, info, "06-boat-week");

  await page.goto("/en/widgets/tides");
  await expect(page.getByTestId("tide-bar").first()).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    page.getByText(tides.high, { exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByText(tides.low, { exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByText(seed.tideObservations[0].source, { exact: false }).first(),
  ).toBeVisible();
  await shot(page, info, "07-tides");

  await page.goto("/en/widgets/local-services");
  await expect(page.getByTestId("local-services-directory")).toBeVisible({
    timeout: 30_000,
  });
  const service = seed.localServices[0];
  const serviceName = service.content.en?.name;
  if (!serviceName) throw new Error("the seeded service has no English name");
  await expect(page.getByText(serviceName)).toBeVisible();
  const call = page.getByTestId(`local-service-call-${service.slug}`);
  await expect(call).toBeVisible();
  await expect(call).toHaveRole("button");
  await shot(page, info, "08-services");

  for (const [index, locale] of locales.slice(1).entries()) {
    const catalog = JSON.parse(
      readFileSync(
        join(__dirname, `../src/i18n/locales/${locale}.json`),
        "utf8",
      ),
    );
    await page.goto(`/${locale}/places`);
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: catalog.places.listTitle.replace(
          "{{destination}}",
          destination.name,
        ),
      }),
    ).toBeVisible();
    await expect(page.getByTestId("places-list").last()).toBeVisible();
    await shot(
      page,
      info,
      `${String(index + 9).padStart(2, "0")}-places-${locale}`,
    );
  }
  expect(errors).toEqual([]);
});
