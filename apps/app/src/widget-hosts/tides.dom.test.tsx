// @vitest-environment happy-dom
import { createRequire } from "node:module";
import { act, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiResult } from "@guia-la/api-client";
import type { Locale } from "@guia-la/core";
import type { TideData } from "@guia-la/contracts";
import { ThemeProvider } from "@guia-la/ui";
import { renderWithTheme } from "@guia-la/testing/render";
import { addWidgetCopy, flagshipRegistry } from "@guia-la/testing/widgets";

import { catalogs, createT } from "@/i18n";

import TidesHost from "./tides";

// The app declares no type package for react-dom, so the server renderer is
// loaded untyped, the way transport.dom.test.tsx loads it.
const { renderToStaticMarkup } = createRequire(import.meta.url)(
  "react-dom/server",
) as { renderToStaticMarkup: (element: ReactNode) => string };

// Force reduced motion so the loading skeleton never pulses: the animation
// frames are irrelevant to the states under test and would make the fake
// clock walk hundreds of frames.
vi.hoisted(() => {
  window.matchMedia = ((query: string) => ({
    matches: /prefers-reduced-motion/.test(query),
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});

/**
 * The tides host (spec mvp-cotijuba 6, 7). Failure class served: a host that
 * makes a request during a static export, restarts the read on every render,
 * hands the screen an answer cut down to its data (the screen reads the
 * envelope), shows a value for an answer that carries none, offers a retry
 * with no API behind it, or renders a page with no h1 or two.
 *
 * The API seam (@/data/api) is mocked, never the widget under it: each test
 * decides what the one read answers. The widget is the real package, the
 * namespace the generated route hands the host. It comes from
 * @guia-la/testing/widgets: an app file may not import a widget package
 * itself (ESLint), and the generated registry has no tides after a Serra
 * composition.
 */

const api = vi.hoisted(() => ({
  hasApi: true,
  tides: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("@/data/api", () => ({
  hasApi: () => api.hasApi,
  readTides: api.tides,
}));

// The way back to the list is a real Link: keep its anchor without loading
// expo-router's navigator.
vi.mock("expo-router", async () => {
  const react = await import("react");
  return {
    Link: ({
      href,
      children,
    }: {
      href: string;
      asChild?: boolean;
      children: ReactElement<object>;
    }) => react.cloneElement(children, { href } as object),
  };
});

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

const widget = flagshipRegistry.tides;
addWidgetCopy(catalogs);
const t = createT("en");

// A fixed clock: the screen compares now with the answer's validity.
const NOW = new Date("2027-01-14T15:00:00Z");
const ZONE = "America/Belem";
const DAY = "2027-01-14";
const SOURCE = "Synthetic Harbour Office tide table";
const STATION = "synthetic-station-01";
const FETCHED_AT = "2027-01-14T09:00:00.000Z";
const LAST_GOOD_AT = "2027-01-10T12:00:00.000Z";
/** America/Belem is UTC-3 and has no daylight saving. */
const BELEM_OFFSET_HOURS = 3;

// Synthetic answers in the contract's shapes; every name is made up and the
// curve is a cosine, never a prediction.
const META = {
  destination: "cotijuba",
  locale: "pt-BR",
  fallback: false,
  generated_at: "2027-01-14T12:00:00.000Z",
  source: "d1",
  valid_until: "2027-01-15T03:00:00.000Z",
  cache: "public-short",
} as const;

/** Hourly heights for one local day: a high near 03:00 and 15:00, a low near 09:00 and 21:00. */
const POINTS = Array.from({ length: 24 }, (_, hour) => ({
  at: new Date(Date.UTC(2027, 0, 14, hour + BELEM_OFFSET_HOURS)).toISOString(),
  local_time: `${String(hour).padStart(2, "0")}:00`,
  height_m:
    Math.round(
      (1.6 + 1.2 * Math.cos((2 * Math.PI * (hour - 3)) / 12.4)) * 100,
    ) / 100,
}));

const CURVE: TideData = {
  data_available: true,
  timezone: ZONE,
  local_date: DAY,
  source: SOURCE,
  station_id: STATION,
  series: {
    fetched_at: FETCHED_AT,
    valid_from: "2027-01-01T03:00:00.000Z",
    valid_until: "2027-01-31T02:59:59.000Z",
  },
  points: POINTS,
};

const ANSWER: ApiResult<TideData> = { ok: true, data: CURVE, meta: META };

/** The client's own result when the request never reached the API. */
const NETWORK_FAILURE: ApiResult<TideData> = {
  ok: false,
  status: 0,
  error: {
    code: "internal_error",
    reason: "internal_error",
    message: "network error",
    requestId: "unknown",
  },
};

/** The station's fetch failed: the answer says why and carries no point. */
const UNAVAILABLE: ApiResult<TideData> = {
  ok: true,
  data: {
    data_available: false,
    reason: "provider_failed",
    timezone: ZONE,
    local_date: DAY,
    last_good_fetch_at: LAST_GOOD_AT,
  },
  meta: META,
};

/**
 * The same curve in an answer that stopped being true before NOW. Only the
 * envelope says so (the series itself runs on), so the screen can only know
 * it from the whole result.
 */
const EXPIRED_ANSWER: ApiResult<TideData> = {
  ...ANSWER,
  meta: { ...META, valid_until: "2027-01-14T12:00:00.000Z" },
};

const LOADING = '[role="progressbar"]';
const ALERT = '[role="alert"]';
const BUTTON = '[role="button"]';
const BARS = '[data-testid="tide-bar"]';
const RETRY = '[role="alert"] [role="button"]';

function all(container: HTMLElement, selector: string): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(selector)];
}

/** Visible text plus every accessible name, where the heights are. */
function textOf(container: HTMLElement): string {
  return (
    (container.textContent ?? "") +
    " " +
    all(container, "[aria-label]")
      .map((element) => element.getAttribute("aria-label"))
      .join(" ")
  );
}

/** An instant as the screen shows it: date and time in the destination's zone. */
function instant(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: ZONE,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

/** The destination's local day, as the curve's heading names it. */
function localDay(locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    dateStyle: "medium",
  }).format(new Date(Date.UTC(2027, 0, 14, 12)));
}

/** The elements that scroll, in document order. */
function scrollers(container: HTMLElement): HTMLElement[] {
  return all(container, "*").filter((element) =>
    /auto|scroll/.test(getComputedStyle(element).overflowY),
  );
}

/** True when `first` comes before `second` in the document. */
function precedes(first: Element | null, second: Element | null): boolean {
  if (first === null || second === null) return false;
  const position = first.compareDocumentPosition(second);
  // The parentheses matter: `!==` binds tighter than `&`.
  return (position & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

function render(locale: Locale = "en", translator = createT(locale)) {
  return renderWithTheme(
    <TidesHost locale={locale} t={translator} widget={widget} />,
  );
}

/** A read the test settles by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Flush the read's promise continuation and the render it causes. */
async function settle(): Promise<void> {
  for (let tick = 0; tick < 3; tick += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

function press(container: HTMLElement, selector: string): void {
  const target = container.querySelector<HTMLElement>(selector);
  expect(target, `expected ${selector} on screen`).not.toBeNull();
  act(() => {
    target?.click();
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  api.hasApi = true;
  api.tides.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("tides host", () => {
  it("links back to the places list in the route's language, whatever the state", async () => {
    // A phone has no other control on this screen: without the link an
    // iPhone visitor can only leave with a gesture nothing shows.
    api.hasApi = false;
    for (const locale of ["en", "pt-BR"] as const) {
      const handle = render(locale);
      try {
        await settle();
        const back = all(handle.container, '[data-testid="back-to-places"]');
        expect(back).toHaveLength(1);
        expect(back[0]?.getAttribute("href")).toBe(`/${locale}/places`);
        expect(back[0]?.textContent).toBe(createT(locale)("common.backToList"));
      } finally {
        handle.unmount();
      }
    }
  });

  it("holds the loading state and makes no read during a static render", () => {
    // A static export renders without effects: the raw HTML of the route is
    // the loading state, and no request goes out (spec mvp-cotijuba 6).
    api.tides.mockResolvedValue(ANSWER);

    const html = renderToStaticMarkup(
      <ThemeProvider initialModeSetting="light">
        <TidesHost locale="en" t={t} widget={widget} />
      </ThemeProvider>,
    );

    expect(api.tides).not.toHaveBeenCalled();
    expect(html).toContain('data-testid="tides-host"');
    expect(html.match(/ role="progressbar"/g)).toHaveLength(1);
    expect(html).toContain(`aria-label="${t("widgets.tides.loading")}"`);
    expect(html.match(/<h1 /g)).toHaveLength(1);
    expect(html).not.toContain(' role="alert"');
    expect(html).not.toContain('data-testid="tide-bar"');
  });

  it("is loading, under the page's one h1, until the read answers", async () => {
    api.tides.mockReturnValue(new Promise(() => {}));
    const handle = render();
    try {
      // The element the native flow waits for is the host's root.
      expect(
        handle.container.firstElementChild?.getAttribute("data-testid"),
      ).toBe("tides-host");
      await settle();

      // One read, started from an effect.
      expect(api.tides).toHaveBeenCalledTimes(1);
      const bars = all(handle.container, LOADING);
      expect(bars).toHaveLength(1);
      expect(bars[0]?.getAttribute("aria-label")).toBe(
        t("widgets.tides.loading"),
      );
      expect(all(handle.container, BARS)).toHaveLength(0);
      expect(all(handle.container, ALERT)).toHaveLength(0);
      expect(all(handle.container, BUTTON)).toHaveLength(0);
      expect(all(handle.container, "h1")).toHaveLength(1);
      expect(handle.container.querySelector("h1")?.textContent).toBe(
        t("widgets.tides.title"),
      );
    } finally {
      handle.unmount();
    }
  });

  it("shows the day's curve with its source, station, checked date and validity, in a scroller", async () => {
    api.tides.mockResolvedValue(ANSWER);
    const handle = render();
    try {
      await settle();
      expect(api.tides).toHaveBeenCalledTimes(1);

      const text = textOf(handle.container);
      expect(all(handle.container, BARS)).toHaveLength(POINTS.length);
      expect(text).toContain(
        t("widgets.tides.provenance", { source: SOURCE, station: STATION }),
      );
      expect(text).toContain(
        t("widgets.tides.checked", { date: instant(FETCHED_AT, "en") }),
      );
      expect(text).toContain(
        t("widgets.tides.validUntil", {
          date: instant(META.valid_until, "en"),
        }),
      );
      expect(text).toContain(
        t("widgets.tides.curveHeading", { date: localDay("en") }),
      );
      expect(text).toContain(t("widgets.tides.high"));
      expect(text).toContain(t("widgets.tides.low"));
      // An available day is not spoken of as an unavailable one.
      expect(text).not.toContain(t("widgets.tides.noFallback"));

      // One h1, the widget's own title: the host adds none.
      expect(all(handle.container, "h1")).toHaveLength(1);
      expect(handle.container.querySelector("h1")?.textContent).toBe(
        t("widgets.tides.title"),
      );
      expect(all(handle.container, LOADING)).toHaveLength(0);
      expect(all(handle.container, ALERT)).toHaveLength(0);

      // The content scrolls on a phone, under exactly one scroller.
      expect(scrollers(handle.container)).toHaveLength(1);
      expect(
        scrollers(handle.container)[0]?.contains(
          handle.container.querySelector("h1"),
        ),
      ).toBe(true);
    } finally {
      handle.unmount();
    }
  });

  it("keeps the weather card under the curve, saying weather is unavailable", async () => {
    api.tides.mockResolvedValue(ANSWER);
    const handle = render();
    try {
      await settle();
      const titles = all(handle.container, '[role="heading"][aria-level="2"]');
      const weatherTitles = titles.filter((heading) =>
        (heading.textContent ?? "").includes(t("widgets.tides.weather.title")),
      );
      // Exactly one weather card: the panel brings its own, so the host
      // must not add a second under it.
      expect(weatherTitles).toHaveLength(1);
      const card = weatherTitles[0]?.parentElement;
      expect(card?.textContent).toContain(
        t("widgets.tides.weather.unavailable"),
      );
      expect(card?.textContent).toContain(t("widgets.tides.weather.noSource"));
      // The card carries no value, and comes after the curve: it is under it.
      expect(card?.querySelectorAll(BARS)).toHaveLength(0);
      expect(card?.textContent).not.toContain(SOURCE);
      const h1 = handle.container.querySelector("h1");
      expect(h1).not.toBeNull();
      expect(precedes(h1, card)).toBe(true);
    } finally {
      handle.unmount();
    }
  });

  it("shows a failed read as an error with retry, and the curve once a retry answers", async () => {
    api.tides
      .mockResolvedValueOnce(NETWORK_FAILURE)
      .mockResolvedValueOnce(ANSWER);
    const handle = render();
    try {
      await settle();
      const [alert] = all(handle.container, ALERT);
      expect(all(handle.container, ALERT)).toHaveLength(1);
      expect(alert?.textContent).toContain(t("widgets.tides.error"));
      // The API's own message is for the logs (D-14): the screen shows
      // catalog strings only.
      expect(handle.container.textContent).not.toContain("network error");
      expect(all(handle.container, BARS)).toHaveLength(0);
      expect(all(handle.container, RETRY)).toHaveLength(1);
      // The page keeps its one h1 over the error.
      expect(all(handle.container, "h1")).toHaveLength(1);
      expect(alert?.querySelector("h1")).toBeNull();

      press(handle.container, RETRY);
      await settle();

      // The read runs again, and only then does a curve appear.
      expect(api.tides).toHaveBeenCalledTimes(2);
      expect(all(handle.container, ALERT)).toHaveLength(0);
      expect(all(handle.container, LOADING)).toHaveLength(0);
      expect(all(handle.container, BARS)).toHaveLength(POINTS.length);
      expect(textOf(handle.container)).toContain(SOURCE);
    } finally {
      handle.unmount();
    }
  });

  it("names a tide source that could not be reached and shows no value", async () => {
    api.tides.mockResolvedValue(UNAVAILABLE);
    const handle = render();
    try {
      await settle();
      const text = textOf(handle.container);
      expect(text).toContain(t("widgets.tides.unavailable.provider_failed"));
      expect(text).toContain(
        t("widgets.tides.lastGood", { date: instant(LAST_GOOD_AT, "en") }),
      );
      expect(text).toContain(t("widgets.tides.noFallback"));

      // No curve and no height; the answer names neither a source nor a
      // checked date, so the screen shows none.
      expect(all(handle.container, BARS)).toHaveLength(0);
      for (const value of [
        SOURCE,
        STATION,
        instant(FETCHED_AT, "en"),
        t("widgets.tides.high"),
        t("widgets.tides.low"),
      ]) {
        expect(text, `no "${value}" on screen`).not.toContain(value);
      }

      // It is an answer, not a failure: there is nothing to retry, and the
      // page keeps its one h1 and the weather card.
      expect(all(handle.container, ALERT)).toHaveLength(0);
      expect(all(handle.container, BUTTON)).toHaveLength(0);
      expect(all(handle.container, "h1")).toHaveLength(1);
      expect(text).toContain(t("widgets.tides.weather.unavailable"));
    } finally {
      handle.unmount();
    }
  });

  it("shows no curve for an answer whose validity, carried by its envelope, ended before now", async () => {
    api.tides.mockResolvedValue(EXPIRED_ANSWER);
    const handle = render();
    try {
      await settle();
      const text = textOf(handle.container);
      expect(text).toContain(
        t("widgets.tides.unavailable.expired", {
          date: instant("2027-01-14T12:00:00.000Z", "en"),
        }),
      );
      expect(text).toContain(
        t("widgets.tides.lastGood", { date: instant(FETCHED_AT, "en") }),
      );
      expect(all(handle.container, BARS)).toHaveLength(0);
      expect(text).not.toContain(SOURCE);
      expect(text).not.toContain(t("widgets.tides.high"));
      expect(all(handle.container, "h1")).toHaveLength(1);
    } finally {
      handle.unmount();
    }
  });

  it("shows the error state, without retry, when the build has no API", async () => {
    // Unset APP_API_URL on native: there is nothing to read and nothing that
    // trying again could change (spec mvp-cotijuba 3).
    api.hasApi = false;
    const handle = render();
    try {
      // From the first render: there is nothing to wait for.
      const [alert] = all(handle.container, ALERT);
      expect(all(handle.container, ALERT)).toHaveLength(1);
      expect(alert?.textContent).toContain(t("widgets.tides.error"));
      expect(all(handle.container, BUTTON)).toHaveLength(0);
      expect(all(handle.container, LOADING)).toHaveLength(0);
      await settle();

      expect(api.tides).not.toHaveBeenCalled();
      // The state title is the page's one h1.
      expect(all(handle.container, "h1")).toHaveLength(1);
      expect(alert?.querySelector("h1")?.textContent).toBe(
        t("widgets.tides.error"),
      );
      // The weather card comes right under the error and says weather is
      // unavailable, as it does with an API.
      const weather = alert?.nextElementSibling;
      expect(weather?.textContent).toContain(t("widgets.tides.weather.title"));
      expect(weather?.textContent).toContain(
        t("widgets.tides.weather.unavailable"),
      );
      expect(scrollers(handle.container)).toHaveLength(1);
    } finally {
      handle.unmount();
    }
  });

  it("makes one request however often it re-renders, for the same locale or a new one", async () => {
    // The widget restarts its read for every new loader: one made on each
    // render would read, and load, forever.
    const answer = deferred<ApiResult<TideData>>();
    api.tides.mockReturnValue(answer.promise);
    const handle = render();
    try {
      await settle();
      expect(api.tides).toHaveBeenCalledTimes(1);

      // The same locale and a new translator: the parent re-rendered.
      handle.rerender(
        <TidesHost locale="en" t={createT("en")} widget={widget} />,
      );
      await settle();
      expect(api.tides).toHaveBeenCalledTimes(1);

      // A new locale: the answer is not asked for again, it has no locale.
      const ptBR = createT("pt-BR");
      // Translated, not the key echoed back.
      expect(ptBR("widgets.tides.title")).not.toBe(t("widgets.tides.title"));
      handle.rerender(<TidesHost locale="pt-BR" t={ptBR} widget={widget} />);
      await settle();
      expect(api.tides).toHaveBeenCalledTimes(1);
      // Still loading: the one read has not answered.
      expect(all(handle.container, BARS)).toHaveLength(0);
      expect(all(handle.container, LOADING)).toHaveLength(1);
      expect(handle.container.querySelector("h1")?.textContent).toBe(
        ptBR("widgets.tides.title"),
      );

      // The read the page started is the one that shows, in Portuguese.
      act(() => {
        answer.resolve(ANSWER);
      });
      await settle();
      expect(api.tides).toHaveBeenCalledTimes(1);
      expect(all(handle.container, BARS)).toHaveLength(POINTS.length);
      const text = textOf(handle.container);
      expect(text).toContain(
        ptBR("widgets.tides.checked", { date: instant(FETCHED_AT, "pt-BR") }),
      );
      expect(text).toContain(SOURCE);
      // Nothing of the English page stays: still the one Portuguese h1.
      expect(text).not.toContain(
        t("widgets.tides.checked", { date: instant(FETCHED_AT, "en") }),
      );
      expect(all(handle.container, "h1")).toHaveLength(1);
      expect(handle.container.querySelector("h1")?.textContent).toBe(
        ptBR("widgets.tides.title"),
      );
    } finally {
      handle.unmount();
    }
  });
});
