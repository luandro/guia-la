// Boats against the real API (M2; spec 5 and 8). The transport page reads
// the real API Worker in workerd through a seeded local D1: nothing is
// mocked, and every expectation below is taken from an answer of that API.
//
// Run it with PLAYWRIGHT_LOCAL_API=1 (playwright.e2e.config.ts): the E2E
// server starts tools/local-api, forwards /v1/* to it on the export's own
// origin, and records video and screenshots for this project only.
//
//   PLAYWRIGHT_LOCAL_API=1 pnpm e2e
//
// Written against the spec text before the transport host landed, so it
// could not be run when it was written. It assumes of the host (spec 5) and
// of the widgets as packages/widgets/transport renders them:
//   - the page is /<locale>/widgets/transport, for en and pt-BR;
//   - NextDepartureCard shows the first departure (day and local time, the
//     route, the operator, "Source: ... · checked ..."), or says that no boat
//     is left today and names the next day of service;
//   - ScheduleList lists each route as a button named with the route, above
//     its schedules' source and checked date;
//   - opening a route shows RouteDetail: the route as the page heading, the
//     week as one level-3 heading a day, and a button as the way back;
//   - a failed read is an alert with the widget's error text and the app's
//     "Try again" button, one per read.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import copy from "../src/i18n/locales/en.json";
import { logPageOnFailure } from "./support";

test.afterEach(logPageOnFailure);

/** The API's prefix for the destination, as @guia-la/api-client spells it. */
const API = "/v1/destinations/cotijuba";
/** The E2E server's control route for the API child (tools/story-server). */
const CONTROL = "/__e2e/local-api";
/** The destination's zone: the checked date is shown in it. */
const ZONE = "America/Belem";

type Words = "en" | "pt-BR";

interface TransportCopy {
  error: string;
  next: {
    heading: string;
    noneToday: string;
    nextService: string;
    noneScheduled: string;
  };
  day: { today: string; tomorrow: string };
  route: string;
  operator: string;
  provenance: string;
  schedules: { heading: string };
  detail: { heading: string };
}

/**
 * A widget catalog, read from its file. The app may not import widget
 * packages outside the generated registry (eslint widget-paths), and the copy
 * these journeys assert on is never retyped here.
 */
function catalog(locale: Words): TransportCopy {
  // Playwright loads this folder's specs as CommonJS (apps/app has no
  // "type": "module"): __dirname, not import.meta.url.
  const file = join(
    __dirname,
    "../../../packages/widgets/transport/locales",
    `${locale}.json`,
  );
  const parsed = JSON.parse(readFileSync(file, "utf8")) as {
    widgets: { transport: TransportCopy };
  };
  return parsed.widgets.transport;
}

const words: Record<Words, TransportCopy> = {
  en: catalog("en"),
  "pt-BR": catalog("pt-BR"),
};

/** The way back from a route: a button. Its label is the host's choice. */
const WAY_BACK: Record<Words, RegExp> = {
  en: /\bback\b/i,
  "pt-BR": /voltar/i,
};

interface Departure {
  route_from: string;
  route_to: string;
  operator: string;
  local_time: string;
  day: "today" | "tomorrow" | "later";
  source?: string;
  checked_at?: string;
}
interface BoatsNext {
  data_available: boolean;
  departures: Departure[];
  next_service_date: string | null;
}
interface ListedRoute {
  route_id: string;
  route_from: string;
  route_to: string;
  schedules: { source: string; checked_at: string }[];
}
interface Schedules {
  data_available: boolean;
  routes: ListedRoute[];
}
interface RouteWeek {
  data_available: boolean;
  days: { local_date: string }[];
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The route as the widgets name it: the catalog's template, filled. */
function routeName(
  locale: Words,
  route: { route_from: string; route_to: string },
) {
  return words[locale].route
    .replace("{{from}}", route.route_from)
    .replace("{{to}}", route.route_to);
}

/**
 * A pattern for a catalog template with its placeholders filled: a value
 * replaces its placeholder literally, a missing one matches any text.
 */
function filled(template: string, values: Record<string, string>): RegExp {
  const source = template
    .split(/(\{\{\w+\}\})/)
    .map((part) => {
      const name = /^\{\{(\w+)\}\}$/.exec(part)?.[1];
      return name === undefined ? escape(part) : (values[name] ?? ".+?");
    })
    .join("");
  return new RegExp(`^\\s*${source}\\s*$`);
}

/** An instant as the checked date the widgets show: a date in the zone. */
function checkedDate(iso: string, locale: Words): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: ZONE,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

/** A schedule's provenance as the widget renders it, as plain text. */
function provenanceLine(
  template: string,
  schedule: { source: string; checked_at: string },
  locale: Words,
): string {
  return template
    .replace("{{source}}", () => schedule.source)
    .replace("{{date}}", () => checkedDate(schedule.checked_at, locale));
}

interface Answer<T> {
  status: number;
  /** Where the answer came from: the page's own origin (spec 3). */
  origin: string;
  data: T;
}

/** The page's next answer to one API read: the request the page itself made. */
function pageAnswer<T>(page: Page, path: string): Promise<Answer<T>> {
  return page
    .waitForResponse(
      (response) =>
        new URL(response.url()).pathname === API + path &&
        ["fetch", "xhr"].includes(response.request().resourceType()),
      { timeout: 30_000 },
    )
    .then(async (response) => {
      const body = (await response.json()) as { data: T };
      return {
        status: response.status(),
        origin: new URL(response.url()).origin,
        data: body.data,
      };
    });
}

/** Open the transport page and prove it shows what the API answered. */
async function expectTransportPage(page: Page, locale: Words) {
  const next = pageAnswer<BoatsNext>(page, "/boats/next");
  const listed = pageAnswer<Schedules>(page, "/boats/schedules");
  await page.goto(`/${locale}/widgets/transport`);
  await expectBoats(page, locale, await next, await listed);
}

/** Prove the open transport page shows these two answers of the API. */
async function expectBoats(
  page: Page,
  locale: Words,
  boats: Answer<BoatsNext>,
  schedules: Answer<Schedules>,
) {
  const text = words[locale];

  // Same origin, and the real API: never a mocked answer.
  expect(new URL(page.url()).origin).toBe(new URL(boats.origin).origin);
  expect(boats.status).toBe(200);
  expect(schedules.status).toBe(200);
  expect(boats.data.data_available).toBe(true);
  expect(schedules.data.data_available).toBe(true);

  // The next boat: a departure, or the honest "no more boats today".
  const [first] = boats.data.departures;
  if (first === undefined) {
    // Nothing in the coming days: the card says so and names the next service.
    expect(boats.data.next_service_date).not.toBeNull();
    await expect(
      page.getByRole("heading", { level: 2, name: text.next.noneToday }),
    ).toBeVisible();
    if (boats.data.next_service_date !== null) {
      await expect(
        page.getByText(filled(text.next.nextService, { date: ".+" })).first(),
      ).toBeVisible();
    }
  } else {
    await expect(
      page.getByRole("heading", { level: 2, name: text.next.heading }),
    ).toBeVisible();
    // The last boat of today has left: said plainly, with the next one shown.
    if (first.day !== "today") {
      await expect(
        page.getByText(text.next.noneToday, { exact: true }),
      ).toBeVisible();
    }
    // The card never derives a day or a time: it shows the server's.
    const day =
      first.day === "today"
        ? text.day.today
        : first.day === "tomorrow"
          ? text.day.tomorrow
          : undefined;
    if (day === undefined) {
      await expect(
        page.getByText(new RegExp(`·\\s*${first.local_time}\\s*$`)).first(),
      ).toBeVisible();
    } else {
      await expect(
        page.getByText(`${day} · ${first.local_time}`, { exact: true }),
      ).toBeVisible();
    }
    await expect(
      page.getByText(routeName(locale, first), { exact: true }).first(),
    ).toBeVisible();
    await expect(
      page
        .getByText(text.operator.replace("{{operator}}", first.operator), {
          exact: true,
        })
        .first(),
    ).toBeVisible();
    // The provenance the card carries (spec 5): source and checked date.
    expect(typeof first.source).toBe("string");
    expect(typeof first.checked_at).toBe("string");
    if (first.source !== undefined && first.checked_at !== undefined) {
      await expect(
        page
          .getByText(
            filled(text.provenance, {
              source: first.source,
              date: checkedDate(first.checked_at, locale),
            }),
          )
          .first(),
      ).toBeVisible();
    }
  }

  // The timetables: every route the API lists, with a source and a checked date.
  await expect(
    page.getByRole("heading", { level: 2, name: text.schedules.heading }),
  ).toBeVisible();
  expect(schedules.data.routes.length).toBeGreaterThan(0);
  for (const route of schedules.data.routes) {
    const row = page
      .getByRole("button", {
        name: new RegExp(escape(routeName(locale, route))),
      })
      .first();
    await expect(row).toBeVisible();
    // The button holds one provenance line per schedule; several schedules
    // may share the same source and checked date, so count each distinct text.
    expect(route.schedules.length).toBeGreaterThan(0);
    const proofs = new Map<string, number>();
    for (const schedule of route.schedules) {
      const proof = provenanceLine(text.provenance, schedule, locale);
      proofs.set(proof, (proofs.get(proof) ?? 0) + 1);
    }
    const entries = [...proofs];
    const firstProof = entries[0]?.[0];
    expect(firstProof).toBeDefined();
    if (firstProof !== undefined) {
      await expect(
        row.getByText(firstProof, { exact: true }).first(),
      ).toBeVisible();
    }
    for (const [proof, count] of entries) {
      await expect(row.getByText(proof, { exact: true })).toHaveCount(count);
    }
  }
}

// The machine boots workerd slowly under load; the app's own read deadline
// is 5 s, and the API is restarted once below.
test.setTimeout(180_000);

test("transport in English: a boat, or no more boats today, with source and checked date", async ({
  page,
}) => {
  await expectTransportPage(page, "en");
});

test("transport in pt-BR: the same answers, in Portuguese", async ({
  page,
}) => {
  await expectTransportPage(page, "pt-BR");
});

test("a route opens its week, and the way back returns to the transport page", async ({
  page,
}) => {
  const listed = pageAnswer<Schedules>(page, "/boats/schedules");
  await page.goto("/en/widgets/transport");
  const schedules = await listed;
  expect(schedules.data.data_available).toBe(true);
  const [route] = schedules.data.routes;
  expect(route).toBeDefined();
  if (route === undefined) return;

  const week = pageAnswer<RouteWeek>(page, `/boats/routes/${route.route_id}`);
  await page
    .getByRole("button", { name: new RegExp(escape(routeName("en", route))) })
    .first()
    .click();
  const detail = await week;
  expect(detail.status).toBe(200);
  expect(detail.data.data_available).toBe(true);

  // The route is the page's heading; the week has one day heading a day.
  await expect(
    page.getByRole("heading", { level: 1, name: routeName("en", route) }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { level: 2, name: words.en.detail.heading }),
  ).toBeVisible();
  const days = page.getByRole("heading", { level: 3 });
  await expect(days).toHaveCount(detail.data.days.length);
  await expect(days.first()).toHaveText(words.en.day.today);

  // The way back (spec 5).
  await page.getByRole("button", { name: WAY_BACK.en }).first().click();
  await expect(
    page.getByRole("heading", { level: 1, name: routeName("en", route) }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { level: 2, name: words.en.schedules.heading }),
  ).toBeVisible();
});

test.describe("while the API is stopped", () => {
  // Whatever stopped the test below, the specs after it need the API. A start
  // while it runs changes nothing.
  test.afterEach(async ({ request }) => {
    const started = await request.post(`${CONTROL}/start`, {
      timeout: 180_000,
    });
    expect(started.ok()).toBe(true);
  });

  test("a stopped API leaves an error with retry for each read; a returned API answers the retry", async ({
    page,
    request,
  }) => {
    await page.goto("/en/widgets/transport");
    const timetables = page.getByRole("heading", {
      level: 2,
      name: words.en.schedules.heading,
    });
    await expect(timetables).toBeVisible();

    // Stop the real API: the E2E server's control route stops its child.
    const stopped = await request.post(`${CONTROL}/stop`, { timeout: 60_000 });
    expect(stopped.ok()).toBe(true);

    // The API lets a browser keep an answer for 60 seconds: drop those copies,
    // so that the reload has to ask the stopped API.
    const devtools = await page.context().newCDPSession(page);
    await devtools.send("Network.clearBrowserCache");

    // Fresh reads fail, and the page shows its error with a way to retry.
    const refused = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.startsWith(API) &&
        response.status() >= 500,
      { timeout: 30_000 },
    );
    await page.reload();
    expect((await refused).status()).toBe(503);
    const retry = page.getByRole("button", { name: copy.common.retry });
    // One error for each read: the next boat and the timetables.
    const alerts = page.getByRole("alert").filter({ hasText: words.en.error });
    for (const each of [alerts, retry]) {
      await expect(each).toHaveCount(2);
      await expect(each.first()).toBeVisible();
      await expect(each.last()).toBeVisible();
    }
    // Nothing from before the stop is shown as current.
    await expect(page.getByText(/·\s*\d\d:\d\d/)).toHaveCount(0);

    // A fresh API (a fresh seed), then every read that failed is retried.
    const started = await request.post(`${CONTROL}/start`, {
      timeout: 180_000,
    });
    expect(started.ok()).toBe(true);
    const next = pageAnswer<BoatsNext>(page, "/boats/next");
    const listed = pageAnswer<Schedules>(page, "/boats/schedules");
    await retry.first().click();
    await expect(retry).toHaveCount(1);
    await retry.click();
    // A button that is gone may only be a read still loading: both sections
    // show what the API now answers.
    await expectBoats(page, "en", await next, await listed);
    await expect(retry).toHaveCount(0);
  });
});
