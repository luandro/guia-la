// The whole Cotijuba visit against the real API (spec mvp-cotijuba 7 and 8):
// language, places, boats, tides and the moto-taxi directory, reached by the
// links a visitor taps, never by typed addresses. It runs with the boats spec
// in the local-API project (playwright.e2e.config.ts), which records video;
// each step also attaches a named full-page picture to the report.
//
// The last journey is the launch state: no tide table has been licensed yet,
// so the API answers without a series and the screen has to say so.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { logPageOnFailure, placesFor } from "./support";

test.afterEach(logPageOnFailure);

const CONTROL = "/__e2e/local-api";
type Words = "en" | "pt-BR";

interface WidgetCopy {
  title: string;
  schedules: { heading: string };
  detail: { heading: string };
  high: string;
  low: string;
  call: string;
  noContact: string;
  noFallback: string;
  unavailable: { no_series: string };
}

/** A catalog of the app or of a widget; the copy is never retyped here. */
function readJson(path: string): unknown {
  return JSON.parse(readFileSync(join(__dirname, path), "utf8"));
}
function widgetCopy(widget: string, locale: Words): WidgetCopy {
  const catalog = readJson(
    `../../../packages/widgets/${widget}/locales/${locale}.json`,
  ) as { widgets: Record<string, WidgetCopy> };
  const copy = catalog.widgets[widget];
  if (copy === undefined) throw new Error(`no copy for ${widget}`);
  return copy;
}
function appCopy(locale: Words) {
  return readJson(`../src/i18n/locales/${locale}.json`) as {
    common: { back: string; backToList: string };
  };
}

async function picture(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(`${name}.png`);
  await page.screenshot({ path, fullPage: true });
  await info.attach(name, { path, contentType: "image/png" });
}

/** Tap a widget's link on the places list, by the name a visitor reads. */
async function open(page: Page, widget: string, locale: Words) {
  const list = page.getByTestId("places-list").last();
  const link = list.getByTestId(`widget-link-${widget}`);
  await expect(link).toHaveText(widgetCopy(widget, locale).title);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/${locale}/widgets/${widget}$`));
}

async function backToPlaces(page: Page, locale: Words) {
  const link = page.getByTestId("back-to-places").last();
  await expect(link).toHaveText(appCopy(locale).common.backToList);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/${locale}/places$`));
  await expect(page.getByTestId("places-list").last()).toBeVisible();
}

for (const locale of ["en", "pt-BR"] as const) {
  test(`the whole visit in ${locale}: places, boats, tides and moto-taxi`, async ({
    page,
  }, info) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
      console.log(`page error: ${error.message}`);
    });
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });

    await page.goto("/");
    await picture(page, info, "01-language");
    await page.locator(`a[href="/${locale}/places"]`).click();
    const [first] = placesFor(locale);
    if (first === undefined) throw new Error("no place in the fixtures");
    await expect(page.getByTestId("places-list")).toContainText(
      first.content.name,
    );
    await picture(page, info, "02-places");
    await page.locator(`a[href="/${locale}/places/${first.slug}"]`).click();
    await expect(
      page.getByRole("heading", { level: 1, name: first.content.name }),
    ).toBeVisible();
    await picture(page, info, "03-place");
    await page.getByText(appCopy(locale).common.backToList).click();
    // The navigator keeps the earlier list, hidden, under the new one.
    await expect(page.getByTestId("places-list")).toHaveCount(2);
    await expect(page.getByTestId("places-list").last()).toBeVisible();

    const boats = widgetCopy("transport", locale);
    await open(page, "transport", locale);
    await expect(
      page.getByRole("heading", { level: 2, name: boats.schedules.heading }),
    ).toBeVisible();
    await picture(page, info, "04-boats");
    await page
      .getByTestId("transport-host")
      .getByRole("button", { name: /Synthetic Cotijuba pier → / })
      .first()
      .click();
    await expect(
      page.getByRole("heading", { level: 2, name: boats.detail.heading }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 3 })).toHaveCount(7);
    await picture(page, info, "05-boat-week");
    await page.getByTestId("transport-back").click();
    await backToPlaces(page, locale);

    const tides = widgetCopy("tides", locale);
    await open(page, "tides", locale);
    await expect(page.getByTestId("tide-bar").first()).toBeVisible();
    for (const word of [tides.high, tides.low]) {
      await expect(page.getByText(word, { exact: true }).first()).toBeVisible();
    }
    await expect(page.getByText(/Synthetic tide provider/)).toBeVisible();
    await picture(page, info, "06-tides");
    await backToPlaces(page, locale);

    const services = widgetCopy("local-services", locale);
    await open(page, "local-services", locale);
    const directory = page.getByTestId("local-services-directory");
    await expect(directory).toBeVisible();
    // A call button only where a phone is published, with consent.
    await expect(
      directory.getByTestId("local-service-call-moto-taxi-do-trapiche"),
    ).toHaveText(services.call);
    await expect(
      directory.getByTestId("local-service-moto-taxi-da-vila"),
    ).toContainText(services.noContact);
    await expect(
      directory.getByTestId("local-service-call-moto-taxi-da-vila"),
    ).toHaveCount(0);
    await picture(page, info, "07-moto-taxi");
    await backToPlaces(page, locale);

    expect(errors).toEqual([]);
  });
}

test.describe("before a tide table is licensed", () => {
  test.beforeAll(async ({ request }) => {
    expect((await request.post(`${CONTROL}/stop`)).ok()).toBe(true);
    const started = await request.post(`${CONTROL}/start?tides=none`, {
      timeout: 180_000,
    });
    expect(started.ok()).toBe(true);
  });
  // Later specs get the full seed again.
  test.afterAll(async ({ request }) => {
    expect((await request.post(`${CONTROL}/stop`)).ok()).toBe(true);
    const started = await request.post(`${CONTROL}/start`, {
      timeout: 180_000,
    });
    expect(started.ok()).toBe(true);
  });

  for (const locale of ["en", "pt-BR"] as const) {
    test(`the tides screen says so in ${locale}, and shows no height`, async ({
      page,
    }, info) => {
      const tides = widgetCopy("tides", locale);
      await page.goto(`/${locale}/places`);
      await open(page, "tides", locale);
      await expect(
        page.getByRole("heading", {
          level: 2,
          name: tides.unavailable.no_series,
        }),
      ).toBeVisible();
      await expect(page.getByText(tides.noFallback)).toBeVisible();
      await expect(page.getByTestId("tide-bar")).toHaveCount(0);
      await expect(page.getByText(/\d\s?m\b/)).toHaveCount(0);
      await picture(page, info, "08-tides-unavailable");
    });
  }
});
