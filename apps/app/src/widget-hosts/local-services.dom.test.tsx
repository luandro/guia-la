// @vitest-environment happy-dom
import { createRequire } from "node:module";
import { act, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Locale } from "@guia-la/core";
import type { LocalServiceData } from "@guia-la/contracts";
import { ThemeProvider } from "@guia-la/ui";
import { renderWithTheme } from "@guia-la/testing/render";
import { addWidgetCopy, flagshipRegistry } from "@guia-la/testing/widgets";

import { API_READ_DEADLINE_MS } from "@/hooks/use-api-read";
import { catalogs, createT } from "@/i18n";

import LocalServicesHost, { type LocalServicesWidget } from "./local-services";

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
 * The local services host (spec mvp-cotijuba 6, 7). Failure class served: a
 * host that makes a request during a static export, asks for the directory
 * in a locale the visitor left or shows that locale's answer under a new
 * one, offers no retry on a failed read or a retry with no API behind it,
 * passes an empty directory off as ready, nests the directory in a second
 * scroller, or renders a page with no h1 or two.
 *
 * The API seam (@/data/api) is mocked, never the hook or the widget under
 * it: each test decides what the one read answers. The widget is the real
 * package, the namespace the generated route hands the host. It comes from
 * @guia-la/testing/widgets: an app file may not import a widget package
 * itself (ESLint), and the generated registry has no local-services after a
 * Serra composition. One test uses a stand-in on purpose: it records what
 * the host hands over, which the real screen does not show.
 */

const api = vi.hoisted(() => ({
  hasApi: true,
  services: vi.fn<(locale: string) => Promise<unknown>>(),
}));

vi.mock("@/data/api", () => ({
  hasApi: () => api.hasApi,
  listLocalServices: api.services,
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

const widget = flagshipRegistry["local-services"];
addWidgetCopy(catalogs);
const t = createT("en");

const DESK = "Synthetic Fixture Desk";
const SOURCE_URL = "https://fixtures.example.invalid/cotijuba/services";

/** One synthetic record in the contract's shape; every name is made up. */
function service(
  n: number,
  name: string,
  summary: string,
  contact: LocalServiceData["contact"],
  checkedAt: string,
): LocalServiceData {
  return {
    id: `fx-svc-${String(n).padStart(3, "0")}`,
    slug: `synthetic-stand-${n}`,
    category_id: "moto-taxi",
    name: {
      value: name,
      locale: "pt-BR",
      fallback: false,
      machineTranslated: false,
    },
    summary: {
      value: summary,
      locale: "pt-BR",
      fallback: false,
      machineTranslated: false,
    },
    contact,
    source: DESK,
    source_url: SOURCE_URL,
    license: "CC0-1.0",
    checked_at: checkedAt,
  };
}

// The placeholder area code (00) is no real line's.
const WITH_PHONE = service(
  1,
  "Synthetic Pier Stand (fictitious)",
  "Fictitious stand near the pier, for tests only.",
  { phone: "(00) 0000-0001", email: null },
  "2026-12-01T12:00:00.000Z",
);
const NO_CONTACT = service(
  2,
  "Synthetic Village Stand (fictitious)",
  "Fictitious record with no published contact.",
  null,
  "2026-11-20T12:00:00.000Z",
);
const NO_PHONE = service(
  3,
  "Synthetic Road Stand (fictitious)",
  "Fictitious record whose contact carries no phone.",
  { phone: null, email: null },
  "2026-10-05T12:00:00.000Z",
);

const DIRECTORY = [WITH_PHONE, NO_CONTACT, NO_PHONE];

const LOADING = '[role="progressbar"]';
const ALERT = '[role="alert"]';
const BUTTON = '[role="button"]';
const RETRY = '[role="alert"] [role="button"]';
const DIRECTORY_VIEW = '[data-testid="local-services-directory"]';
const CALLS = '[data-testid^="local-service-call-"]';
const CARDS = '[data-testid^="local-service-"]';

type Translate = (
  key: string,
  options?: Record<string, string | number>,
) => string;

function all(container: HTMLElement, selector: string): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(selector)];
}

/** The service cards: every local-service-* element that is not a call button. */
function cards(container: HTMLElement): HTMLElement[] {
  return all(container, CARDS).filter((element) => !element.matches(CALLS));
}

/** Visible text plus every accessible name, where the call buttons are named. */
function textOf(container: HTMLElement): string {
  return (
    (container.textContent ?? "") +
    " " +
    all(container, "[aria-label]")
      .map((element) => element.getAttribute("aria-label"))
      .join(" ")
  );
}

/** The elements that scroll, in document order. */
function scrollers(container: HTMLElement): HTMLElement[] {
  return all(container, "*").filter((element) =>
    /auto|scroll/.test(getComputedStyle(element).overflowY),
  );
}

/** The checked-at day as the screen shows it: read in UTC, so no clock shifts it. */
function checkedDay(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(iso));
}

/** The provenance line of a service card, in the translator's language. */
function provenanceOf(
  entry: LocalServiceData,
  translator: Translate,
  locale: string,
): string {
  return `${translator("widgets.local-services.source")}: ${entry.source} · ${translator("widgets.local-services.checked")} ${checkedDay(entry.checked_at, locale)}`;
}

function render(locale: Locale = "en", translator = createT(locale)) {
  return renderWithTheme(
    <LocalServicesHost locale={locale} t={translator} widget={widget} />,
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

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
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
  api.hasApi = true;
  api.services.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("local services host", () => {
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
    api.services.mockResolvedValue(DIRECTORY);

    const html = renderToStaticMarkup(
      <ThemeProvider initialModeSetting="light">
        <LocalServicesHost locale="en" t={t} widget={widget} />
      </ThemeProvider>,
    );

    expect(api.services).not.toHaveBeenCalled();
    expect(html).toContain('data-testid="local-services-host"');
    expect(html.match(/ role="progressbar"/g)).toHaveLength(1);
    expect(html).toContain(
      `aria-label="${t("widgets.local-services.loading")}"`,
    );
    expect(html.match(/<h1 /g)).toHaveLength(1);
    expect(html).toContain(t("widgets.local-services.title"));
    expect(html).not.toContain(' role="alert"');
    expect(html).not.toContain("local-service-");
  });

  it("is loading, under the page's one h1, until the directory answers", async () => {
    api.services.mockReturnValue(new Promise(() => {}));
    const handle = render();
    try {
      // The element the native flow waits for is the host's root.
      expect(
        handle.container.firstElementChild?.getAttribute("data-testid"),
      ).toBe("local-services-host");
      await settle();

      // One read, started from an effect, in the route's locale.
      expect(api.services).toHaveBeenCalledTimes(1);
      expect(api.services).toHaveBeenCalledWith("en");
      const bars = all(handle.container, LOADING);
      expect(bars).toHaveLength(1);
      expect(bars[0]?.getAttribute("aria-label")).toBe(
        t("widgets.local-services.loading"),
      );
      expect(cards(handle.container)).toHaveLength(0);
      expect(all(handle.container, CALLS)).toHaveLength(0);
      expect(all(handle.container, ALERT)).toHaveLength(0);
      expect(all(handle.container, BUTTON)).toHaveLength(0);
      expect(all(handle.container, "h1")).toHaveLength(1);
      expect(handle.container.querySelector("h1")?.textContent).toBe(
        t("widgets.local-services.title"),
      );
    } finally {
      handle.unmount();
    }
  });

  it("lists the directory with each service's source and checked date, in one scroller", async () => {
    api.services.mockResolvedValue(DIRECTORY);
    const translator = createT("en");
    const handle = render("en", translator);
    try {
      await settle();
      expect(api.services).toHaveBeenCalledExactlyOnceWith("en");

      const text = textOf(handle.container);
      expect(cards(handle.container)).toHaveLength(DIRECTORY.length);
      for (const entry of DIRECTORY) {
        expect(text).toContain(entry.name.value);
        expect(text).toContain(entry.summary.value);
        expect(text).toContain(provenanceOf(entry, translator, "en"));
      }

      // One h1, the widget's own title inside its directory.
      expect(all(handle.container, "h1")).toHaveLength(1);
      expect(handle.container.querySelector("h1")?.textContent).toBe(
        t("widgets.local-services.title"),
      );
      expect(all(handle.container, LOADING)).toHaveLength(0);
      expect(all(handle.container, ALERT)).toHaveLength(0);

      // The screen scrolls by itself: the directory is the one scroller, so
      // the host nested it in none.
      expect(scrollers(handle.container)).toHaveLength(1);
      expect(scrollers(handle.container)[0]?.getAttribute("data-testid")).toBe(
        "local-services-directory",
      );
      expect(
        scrollers(handle.container)[0]?.contains(
          handle.container.querySelector("h1"),
        ),
      ).toBe(true);
    } finally {
      handle.unmount();
    }
  });

  it("offers a call button only for a service with a published phone", async () => {
    api.services.mockResolvedValue(DIRECTORY);
    const handle = render();
    try {
      await settle();

      const calls = all(handle.container, CALLS);
      expect(
        calls.map((element) => element.getAttribute("data-testid")),
      ).toEqual([`local-service-call-${WITH_PHONE.slug}`]);
      // The button is named after its service, for screen readers.
      expect(calls[0]?.getAttribute("aria-label")).toBe(
        `${t("widgets.local-services.call")}: ${WITH_PHONE.name.value}`,
      );
      expect(calls[0]?.textContent).toContain(t("widgets.local-services.call"));

      // A service with no contact, and one whose contact has no phone: each
      // says so and offers no button.
      for (const entry of [NO_CONTACT, NO_PHONE]) {
        const card = handle.container.querySelector(
          `[data-testid="local-service-${entry.slug}"]`,
        );
        expect(card?.querySelector(CALLS)).toBeNull();
        expect(card?.textContent).toContain(
          t("widgets.local-services.noContact"),
        );
      }
      // It is the page's only button.
      expect(all(handle.container, BUTTON)).toHaveLength(1);
    } finally {
      handle.unmount();
    }
  });

  it("shows a failed read as an error with retry, and the directory once a retry answers", async () => {
    const second = deferred<LocalServiceData[]>();
    api.services
      .mockRejectedValueOnce(new Error("network error"))
      .mockReturnValueOnce(second.promise);
    const handle = render();
    try {
      await settle();
      const [alert] = all(handle.container, ALERT);
      expect(all(handle.container, ALERT)).toHaveLength(1);
      expect(alert?.textContent).toContain(t("widgets.local-services.error"));
      // The read's own message is for the logs (D-14): the screen shows
      // catalog strings only.
      expect(handle.container.textContent).not.toContain("network error");
      expect(cards(handle.container)).toHaveLength(0);
      expect(all(handle.container, RETRY)).toHaveLength(1);
      // The error title is the page's one h1.
      expect(all(handle.container, "h1")).toHaveLength(1);
      expect(alert?.querySelector("h1")?.textContent).toBe(
        t("widgets.local-services.error"),
      );

      press(handle.container, RETRY);
      // Loading at once, and nothing left of the error.
      expect(all(handle.container, ALERT)).toHaveLength(0);
      expect(all(handle.container, LOADING)).toHaveLength(1);
      expect(all(handle.container, "h1")).toHaveLength(1);

      await settle();
      // The read runs again, in the route's locale.
      expect(api.services).toHaveBeenCalledTimes(2);
      expect(api.services).toHaveBeenLastCalledWith("en");
      act(() => {
        second.resolve(DIRECTORY);
      });
      await settle();
      expect(handle.container.querySelector(DIRECTORY_VIEW)).not.toBeNull();
      expect(cards(handle.container)).toHaveLength(DIRECTORY.length);
      expect(all(handle.container, ALERT)).toHaveLength(0);
      expect(all(handle.container, LOADING)).toHaveLength(0);
      expect(all(handle.container, "h1")).toHaveLength(1);
    } finally {
      handle.unmount();
    }
  });

  it("turns a read still pending at 5 s into the error, with retry", async () => {
    api.services.mockReturnValue(new Promise(() => {}));
    const handle = render();
    try {
      await settle();
      await advance(API_READ_DEADLINE_MS - 1);
      expect(all(handle.container, ALERT)).toHaveLength(0);
      expect(all(handle.container, LOADING)).toHaveLength(1);

      await advance(1);
      expect(all(handle.container, ALERT)).toHaveLength(1);
      expect(all(handle.container, RETRY)).toHaveLength(1);
      expect(all(handle.container, LOADING)).toHaveLength(0);
      expect(all(handle.container, "h1")).toHaveLength(1);
      // Still the one read: the deadline gave up on it, nothing replaced it.
      expect(api.services).toHaveBeenCalledTimes(1);
    } finally {
      handle.unmount();
    }
  });

  it("says the directory is empty when the API answers with no service", async () => {
    api.services.mockResolvedValue([]);
    const handle = render();
    try {
      await settle();
      const text = textOf(handle.container);
      expect(text).toContain(t("widgets.local-services.empty"));
      expect(text).toContain(t("widgets.local-services.emptyHint"));

      // The empty title is the page's one h1; nothing else is on screen.
      expect(all(handle.container, "h1")).toHaveLength(1);
      expect(handle.container.querySelector("h1")?.textContent).toBe(
        t("widgets.local-services.empty"),
      );
      expect(handle.container.querySelector(DIRECTORY_VIEW)).toBeNull();
      expect(cards(handle.container)).toHaveLength(0);
      expect(all(handle.container, BUTTON)).toHaveLength(0);
      expect(all(handle.container, LOADING)).toHaveLength(0);
      expect(all(handle.container, ALERT)).toHaveLength(0);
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
      expect(alert?.textContent).toContain(t("widgets.local-services.error"));
      expect(alert?.textContent).not.toContain(
        t("widgets.local-services.retry"),
      );
      expect(all(handle.container, BUTTON)).toHaveLength(0);
      expect(all(handle.container, LOADING)).toHaveLength(0);
      await settle();

      expect(api.services).not.toHaveBeenCalled();
      expect(cards(handle.container)).toHaveLength(0);
      // The error title is the page's one h1.
      expect(all(handle.container, "h1")).toHaveLength(1);
      expect(alert?.querySelector("h1")?.textContent).toBe(
        t("widgets.local-services.error"),
      );
    } finally {
      handle.unmount();
    }
  });

  it("reads again for a new locale, in that locale, and shows nothing of the previous one", async () => {
    const second = deferred<LocalServiceData[]>();
    api.services
      .mockResolvedValueOnce(DIRECTORY)
      .mockReturnValueOnce(second.promise);
    const handle = render();
    try {
      await settle();
      expect(cards(handle.container)).toHaveLength(DIRECTORY.length);

      const ptBR = createT("pt-BR");
      // Translated, not the key echoed back.
      expect(ptBR("widgets.local-services.title")).not.toBe(
        t("widgets.local-services.title"),
      );
      handle.rerender(
        <LocalServicesHost locale="pt-BR" t={ptBR} widget={widget} />,
      );
      // Loading at once under the new locale: no English service stays.
      expect(cards(handle.container)).toHaveLength(0);
      expect(all(handle.container, LOADING)).toHaveLength(1);
      expect(all(handle.container, ALERT)).toHaveLength(0);
      expect(all(handle.container, "h1")).toHaveLength(1);
      expect(handle.container.querySelector("h1")?.textContent).toBe(
        ptBR("widgets.local-services.title"),
      );

      await settle();
      // Asked again, for the new locale.
      expect(api.services).toHaveBeenCalledTimes(2);
      expect(api.services).toHaveBeenLastCalledWith("pt-BR");

      act(() => {
        second.resolve(DIRECTORY);
      });
      await settle();
      const text = textOf(handle.container);
      expect(cards(handle.container)).toHaveLength(DIRECTORY.length);
      expect(text).toContain(provenanceOf(WITH_PHONE, ptBR, "pt-BR"));
      expect(text).not.toContain(provenanceOf(WITH_PHONE, t, "en"));
      expect(all(handle.container, "h1")).toHaveLength(1);
      expect(all(handle.container, LOADING)).toHaveLength(0);
    } finally {
      handle.unmount();
    }
  });

  it("ignores the answer of the locale the visitor left", async () => {
    const english = deferred<LocalServiceData[]>();
    const portuguese = deferred<LocalServiceData[]>();
    api.services
      .mockReturnValueOnce(english.promise)
      .mockReturnValueOnce(portuguese.promise);
    const handle = render();
    try {
      await settle();
      handle.rerender(
        <LocalServicesHost
          locale="pt-BR"
          t={createT("pt-BR")}
          widget={widget}
        />,
      );
      await settle();
      expect(api.services).toHaveBeenCalledTimes(2);

      // The English read answers now, under the Portuguese page.
      act(() => {
        english.resolve(DIRECTORY);
      });
      await settle();
      expect(cards(handle.container)).toHaveLength(0);
      expect(all(handle.container, LOADING)).toHaveLength(1);
      expect(handle.container.textContent).not.toContain(WITH_PHONE.name.value);

      // The Portuguese read is the one that shows.
      act(() => {
        portuguese.resolve(DIRECTORY);
      });
      await settle();
      expect(cards(handle.container)).toHaveLength(DIRECTORY.length);
      expect(all(handle.container, LOADING)).toHaveLength(0);
    } finally {
      handle.unmount();
    }
  });

  it("hands the widget the directory and the locale, and leaves the call to the widget", async () => {
    const handed: unknown[] = [];
    const recorder: LocalServicesWidget = {
      // The parameter is spelled out: a ComponentType gives an arrow
      // function no contextual type to infer it from.
      LocalServicesScreen: (props: {
        state?: unknown;
        t?: unknown;
        services?: unknown;
        onRetry?: unknown;
        locale?: unknown;
      }) => {
        handed.push(props);
        return null;
      },
    };
    api.services.mockResolvedValue(DIRECTORY);
    const translator = createT("en");
    const handle = renderWithTheme(
      <LocalServicesHost locale="en" t={translator} widget={recorder} />,
    );
    try {
      await settle();
      expect(handed[0]).toMatchObject({ state: "loading" });
      const ready = handed.at(-1) ?? {};
      expect(ready).toMatchObject({
        state: "ready",
        services: DIRECTORY,
        locale: "en",
        t: translator,
      });
      // The widget opens the tel: link itself, and nothing is retried on a
      // ready directory.
      expect(ready).not.toHaveProperty("onCall");
      expect(ready).not.toHaveProperty("onRetry");
    } finally {
      handle.unmount();
    }
  });
});
