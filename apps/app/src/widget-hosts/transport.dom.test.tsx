// @vitest-environment happy-dom
import { createRequire } from "node:module";
import { act, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Locale } from "@guia-la/core";
import type {
  BoatProvenanceData,
  BoatRouteData,
  BoatScheduleListData,
  BoatSchedulePayload,
} from "@guia-la/contracts";
import { ThemeProvider } from "@guia-la/ui";
import { renderWithTheme } from "@guia-la/testing/render";

import { API_READ_DEADLINE_MS } from "@/hooks/use-api-read";
import { createT } from "@/i18n";

import TransportHost from "./transport";

// The app declares no type package for react-dom, so the server renderer is
// loaded untyped, the way use-api-read.dom.test.tsx loads it.
const { renderToStaticMarkup } = createRequire(import.meta.url)(
  "react-dom/server",
) as { renderToStaticMarkup: (element: ReactNode) => string };

// Force reduced motion so the loading skeletons never pulse: the animation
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
 * The transport host (spec mvp-cotijuba 5, 6). Failure class served: a host
 * that hides one section when the other read fails, shows a dead retry, drops
 * the way back, shows data of a locale or route left behind, or makes a
 * request during a static export.
 *
 * The API seam (@/data/api) is mocked, never the hook or the state views
 * under it: each test decides what a read answers. The widget itself cannot
 * be imported here (only generated files may import a widget package), so
 * stand-ins print what the host handed them.
 */

const api = vi.hoisted(() => ({
  hasApi: true,
  next: vi.fn<() => Promise<unknown>>(),
  schedules: vi.fn<() => Promise<unknown>>(),
  route: vi.fn<(routeId: string) => Promise<unknown>>(),
}));

vi.mock("@/data/api", () => ({
  hasApi: () => api.hasApi,
  readNextBoats: api.next,
  readBoatSchedules: api.schedules,
  readBoatRoute: api.route,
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

const ROUTE_ID = "r-0123456789abcdef";
const t = createT("en");

// Synthetic answers in the contracts' shapes; every name is made up.
const PROVENANCE = {
  source: "Synthetic River Line timetable",
  source_url: "https://example.org/synthetic-timetable",
  checked_at: "2026-11-01T12:00:00.000Z",
  license: "CC-BY-4.0",
};
const LEG = {
  route_from: "Synthetic Pier A",
  route_to: "Synthetic Pier B",
};

const NEXT: BoatProvenanceData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-23",
  departures: [
    {
      ...LEG,
      ...PROVENANCE,
      schedule_id: "fx-boat-002",
      operator: "Synthetic River Line",
      departs_at: "2026-12-23T17:00:00.000Z",
      local_date: "2026-12-23",
      local_time: "14:00",
      day: "today",
    },
  ],
  next_service_date: null,
};

const SCHEDULE: BoatSchedulePayload = {
  schedule_id: "fx-boat-002",
  operator: "Synthetic River Line",
  days: ["sat", "sun"],
  departures: ["08:00", "14:00"],
  valid_from: "2026-01-05",
  valid_until: "2026-12-20",
  validity: "current",
  exceptions: [],
  ...PROVENANCE,
};

const SCHEDULES: BoatScheduleListData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-23",
  routes: [{ route_id: ROUTE_ID, ...LEG, schedules: [SCHEDULE] }],
};

const ROUTE: BoatRouteData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-23",
  route: { route_id: ROUTE_ID, ...LEG },
  schedules: [SCHEDULE],
  days: [
    {
      local_date: "2026-12-23",
      weekday: "wed",
      day: "today",
      exception: false,
      departures: [
        {
          schedule_id: "fx-boat-002",
          operator: "Synthetic River Line",
          local_time: "14:00",
          departs_at: "2026-12-23T17:00:00.000Z",
          departed: false,
        },
      ],
    },
  ],
};

/** What each stand-in was handed, in render order. */
const seen = {
  next: [] as { t: unknown; locale: string }[],
  schedules: [] as { t: unknown; locale: string }[],
  route: [] as { t: unknown; locale: string }[],
};

type StandInProps = {
  data: unknown;
  t: (key: string) => string;
  locale: string;
  onOpenRoute?: (routeId: string) => void;
};

/** A stand-in for the transport widget: it prints the answer it was given. */
const widget = {
  NextDepartureCard: ({ data, t, locale }: StandInProps) => {
    seen.next.push({ t, locale });
    return <output data-widget="next">{JSON.stringify(data)}</output>;
  },
  ScheduleList: ({ data, t, locale, onOpenRoute }: StandInProps) => {
    seen.schedules.push({ t, locale });
    return (
      <output data-widget="schedules">
        {JSON.stringify(data)}
        <button onClick={() => onOpenRoute?.(ROUTE_ID)} />
      </output>
    );
  },
  RouteDetail: ({ data, t, locale }: StandInProps) => {
    seen.route.push({ t, locale });
    return <output data-widget="route">{JSON.stringify(data)}</output>;
  },
};

const OPEN_ROUTE = '[data-widget="schedules"] button';
const BACK = '[data-testid="transport-back"]';
const RETRY = '[role="alert"] [role="button"]';

function all(container: HTMLElement, selector: string): Element[] {
  return [...container.querySelectorAll(selector)];
}

function render(locale: Locale = "en", translator = createT(locale)) {
  return renderWithTheme(
    <TransportHost locale={locale} t={translator} widget={widget} />,
  );
}

/** A read the test settles by hand. */
function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise<unknown>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Flush a read's promise continuation and the render it causes. */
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

/** Queue both list reads: `failing` rejects, the other answers its data. */
function failOne(failing: "next" | "schedules"): void {
  api.next.mockReset();
  api.schedules.mockReset();
  for (const name of ["next", "schedules"] as const) {
    if (name === failing)
      api[name].mockRejectedValue(new Error("network error"));
    else api[name].mockResolvedValue(name === "next" ? NEXT : SCHEDULES);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  api.hasApi = true;
  api.next.mockReset();
  api.schedules.mockReset();
  api.route.mockReset();
  for (const handed of [seen.next, seen.schedules, seen.route])
    handed.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("transport host", () => {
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
    api.next.mockResolvedValue(NEXT);
    api.schedules.mockResolvedValue(SCHEDULES);

    const html = renderToStaticMarkup(
      <ThemeProvider initialModeSetting="light">
        <TransportHost locale="en" t={t} widget={widget} />
      </ThemeProvider>,
    );

    expect(api.next).not.toHaveBeenCalled();
    expect(api.schedules).not.toHaveBeenCalled();
    expect(api.route).not.toHaveBeenCalled();
    expect(html).toContain('data-testid="transport-host"');
    expect(html.match(/role="progressbar"/g)).toHaveLength(2);
    expect(html).not.toContain("data-widget");
  });

  it("shows one loading state per read and no widget until an answer arrives", async () => {
    api.next.mockReturnValue(new Promise(() => {}));
    api.schedules.mockReturnValue(new Promise(() => {}));
    const handle = render();
    try {
      await settle();

      // The element the native flow waits for is the host's root.
      expect(
        handle.container.firstElementChild?.getAttribute("data-testid"),
      ).toBe("transport-host");
      expect(api.next).toHaveBeenCalledTimes(1);
      expect(api.schedules).toHaveBeenCalledTimes(1);
      expect(api.route).not.toHaveBeenCalled();

      const bars = all(handle.container, '[role="progressbar"]');
      expect(bars).toHaveLength(2);
      for (const bar of bars) {
        expect(bar.getAttribute("aria-label")).toBe(
          t("widgets.transport.loading"),
        );
      }
      expect(all(handle.container, "[data-widget]")).toHaveLength(0);
      expect(all(handle.container, '[role="alert"]')).toHaveLength(0);
    } finally {
      handle.unmount();
    }
  });

  it("hands each read's answer to the widget with the route's t and locale", async () => {
    api.next.mockResolvedValue(NEXT);
    api.schedules.mockResolvedValue(SCHEDULES);
    const translator = createT("en");
    const handle = render("en", translator);
    try {
      await settle();

      expect(
        handle.container.querySelector('[data-widget="next"]')?.textContent,
      ).toBe(JSON.stringify(NEXT));
      expect(
        handle.container.querySelector('[data-widget="schedules"]')
          ?.textContent,
      ).toBe(JSON.stringify(SCHEDULES));
      expect(seen.next[0]).toEqual({ t: translator, locale: "en" });
      expect(seen.schedules[0]).toEqual({ t: translator, locale: "en" });

      // One h1, the page title, over the widget's own level-2 headings.
      expect(all(handle.container, "h1")).toHaveLength(1);
      expect(handle.container.querySelector("h1")?.textContent).toBe(
        t("widgets.transport.title"),
      );
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(0);
      expect(all(handle.container, '[role="alert"]')).toHaveLength(0);
      expect(handle.container.querySelector(BACK)).toBeNull();
    } finally {
      handle.unmount();
    }
  });

  it.each(["next", "schedules"] as const)(
    "keeps the other section on screen when the %s read fails",
    async (failing) => {
      failOne(failing);
      const shown = failing === "next" ? "schedules" : "next";
      const handle = render();
      try {
        await settle();

        const [alert] = all(handle.container, '[role="alert"]');
        expect(all(handle.container, '[role="alert"]')).toHaveLength(1);
        expect(alert?.textContent).toContain(t("places.errorTitle"));
        expect(alert?.textContent).toContain(t("widgets.transport.error"));
        expect(alert?.textContent).not.toContain(t("places.timeout"));
        // The read's own message is for the logs (D-14): the screen shows
        // catalog strings only.
        expect(handle.container.textContent).not.toContain("network error");
        expect(all(handle.container, RETRY)).toHaveLength(1);

        expect(
          handle.container.querySelector(`[data-widget="${shown}"]`),
        ).not.toBeNull();
        expect(all(handle.container, "[data-widget]")).toHaveLength(1);
        expect(all(handle.container, '[role="progressbar"]')).toHaveLength(0);
        // The error title sits under the page's h1.
        expect(all(handle.container, "h1")).toHaveLength(1);
        expect(alert?.querySelector("h2")).not.toBeNull();
      } finally {
        handle.unmount();
      }
    },
  );

  it("turns a read still pending at 5 s into the timeout error, with retry", async () => {
    api.next.mockReturnValue(new Promise(() => {}));
    api.schedules.mockResolvedValue(SCHEDULES);
    const handle = render();
    try {
      await settle();
      await advance(API_READ_DEADLINE_MS - 1);
      expect(all(handle.container, '[role="alert"]')).toHaveLength(0);

      await advance(1);
      const [alert] = all(handle.container, '[role="alert"]');
      expect(all(handle.container, '[role="alert"]')).toHaveLength(1);
      expect(alert?.textContent).toContain(t("places.timeout"));
      expect(alert?.textContent).not.toContain(t("widgets.transport.error"));
      expect(all(handle.container, RETRY)).toHaveLength(1);
      expect(
        handle.container.querySelector('[data-widget="schedules"]'),
      ).not.toBeNull();
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(0);
    } finally {
      handle.unmount();
    }
  });

  it("retries only the read that failed", async () => {
    const second = deferred();
    api.next
      .mockRejectedValueOnce(new Error("network error"))
      .mockReturnValueOnce(second.promise);
    api.schedules.mockResolvedValue(SCHEDULES);
    const handle = render();
    try {
      await settle();
      expect(all(handle.container, '[role="alert"]')).toHaveLength(1);
      expect(api.next).toHaveBeenCalledTimes(1);

      press(handle.container, RETRY);

      // Loading at once, and the other section is neither redrawn nor read again.
      expect(all(handle.container, '[role="alert"]')).toHaveLength(0);
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(1);
      expect(
        handle.container.querySelector('[data-widget="schedules"]'),
      ).not.toBeNull();
      expect(api.schedules).toHaveBeenCalledTimes(1);

      // The failed read runs again; the other does not.
      await settle();
      expect(api.next).toHaveBeenCalledTimes(2);
      expect(api.schedules).toHaveBeenCalledTimes(1);
      expect(seen.next).toHaveLength(0);
      act(() => {
        second.resolve(NEXT);
      });
      await settle();
      expect(
        handle.container.querySelector('[data-widget="next"]')?.textContent,
      ).toBe(JSON.stringify(NEXT));
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(0);
      expect(all(handle.container, '[role="alert"]')).toHaveLength(0);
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
      expect(all(handle.container, '[role="alert"]')).toHaveLength(2);
      await settle();

      expect(api.next).not.toHaveBeenCalled();
      expect(api.schedules).not.toHaveBeenCalled();
      expect(api.route).not.toHaveBeenCalled();
      for (const alert of all(handle.container, '[role="alert"]')) {
        expect(alert.textContent).toContain(t("widgets.transport.error"));
      }
      expect(all(handle.container, '[role="button"]')).toHaveLength(0);
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(0);
      expect(all(handle.container, "h1")).toHaveLength(1);
    } finally {
      handle.unmount();
    }
  });

  it("opens a route from the list: the detail replaces it and offers a way back", async () => {
    api.next.mockResolvedValue(NEXT);
    api.schedules.mockResolvedValue(SCHEDULES);
    const detail = deferred();
    api.route.mockReturnValue(detail.promise);
    const translator = createT("en");
    const handle = render("en", translator);
    try {
      await settle();
      expect(handle.container.querySelector(BACK)).toBeNull();

      press(handle.container, OPEN_ROUTE);
      await settle();

      expect(api.route).toHaveBeenCalledTimes(1);
      expect(api.route).toHaveBeenCalledWith(ROUTE_ID);
      // The list is gone while the route is open; the host element stays.
      expect(all(handle.container, "[data-widget]")).toHaveLength(0);
      expect(
        handle.container.firstElementChild?.getAttribute("data-testid"),
      ).toBe("transport-host");
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(1);
      expect(handle.container.querySelector(BACK)?.textContent).toBe(
        t("common.back"),
      );

      act(() => {
        detail.resolve(ROUTE);
      });
      await settle();
      expect(
        handle.container.querySelector('[data-widget="route"]')?.textContent,
      ).toBe(JSON.stringify(ROUTE));
      expect(seen.route[0]).toEqual({ t: translator, locale: "en" });
      expect(handle.container.querySelector(BACK)).not.toBeNull();
    } finally {
      handle.unmount();
    }
  });

  it("goes back to the list, and the open route's late answer never shows", async () => {
    api.next.mockResolvedValue(NEXT);
    api.schedules.mockResolvedValue(SCHEDULES);
    const detail = deferred();
    api.route.mockReturnValue(detail.promise);
    const handle = render();
    try {
      await settle();
      press(handle.container, OPEN_ROUTE);
      await settle();
      expect(api.next).toHaveBeenCalledTimes(1);

      press(handle.container, BACK);

      expect(handle.container.querySelector(BACK)).toBeNull();
      // Both sections load again; neither reuses the answer of the earlier
      // visit (the route section took the first section's place).
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(2);
      expect(all(handle.container, "[data-widget]")).toHaveLength(0);
      await settle();
      // The list is read again for the visitor who came back.
      expect(api.next).toHaveBeenCalledTimes(2);
      expect(api.schedules).toHaveBeenCalledTimes(2);

      // The route left behind answers now: it stays off the screen.
      act(() => {
        detail.resolve(ROUTE);
      });
      await settle();
      expect(seen.route).toHaveLength(0);
      expect(
        handle.container.querySelector('[data-widget="route"]'),
      ).toBeNull();
      expect(all(handle.container, "[data-widget]")).toHaveLength(2);
    } finally {
      handle.unmount();
    }
  });

  it("shows a failed route read with its own retry, and the way back stays", async () => {
    api.next.mockResolvedValue(NEXT);
    api.schedules.mockResolvedValue(SCHEDULES);
    const second = deferred();
    api.route
      .mockRejectedValueOnce(new Error("network error"))
      .mockReturnValueOnce(second.promise);
    const handle = render();
    try {
      await settle();
      press(handle.container, OPEN_ROUTE);
      await settle();

      const [alert] = all(handle.container, '[role="alert"]');
      expect(all(handle.container, '[role="alert"]')).toHaveLength(1);
      expect(alert?.textContent).toContain(t("widgets.transport.error"));
      expect(all(handle.container, "[data-widget]")).toHaveLength(0);
      expect(handle.container.querySelector(BACK)).not.toBeNull();
      // The read is the page's only content here: its title is the h1.
      expect(alert?.querySelector("h1")).not.toBeNull();

      press(handle.container, RETRY);
      expect(all(handle.container, '[role="alert"]')).toHaveLength(0);
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(1);

      await settle();
      expect(api.route).toHaveBeenCalledTimes(2);
      act(() => {
        second.resolve(ROUTE);
      });
      await settle();
      expect(
        handle.container.querySelector('[data-widget="route"]'),
      ).not.toBeNull();
      expect(handle.container.querySelector(BACK)).not.toBeNull();
    } finally {
      handle.unmount();
    }
  });

  it("names the way back in the route's language", async () => {
    api.next.mockResolvedValue(NEXT);
    api.schedules.mockResolvedValue(SCHEDULES);
    api.route.mockReturnValue(new Promise(() => {}));
    const handle = render("en");
    try {
      await settle();
      press(handle.container, OPEN_ROUTE);

      // The label is translated, not the key echoed back.
      const label = (locale: Locale) => createT(locale)("common.back");
      expect(label("pt-BR")).not.toBe(label("en"));
      expect(handle.container.querySelector(BACK)?.textContent).toBe(
        label("en"),
      );

      handle.rerender(
        <TransportHost locale="pt-BR" t={createT("pt-BR")} widget={widget} />,
      );
      expect(handle.container.querySelector(BACK)?.textContent).toBe(
        label("pt-BR"),
      );
    } finally {
      handle.unmount();
    }
  });

  it("reads again for a new locale and shows nothing of the previous one", async () => {
    api.schedules.mockResolvedValue(SCHEDULES);
    const second = deferred();
    api.next.mockResolvedValueOnce(NEXT).mockReturnValueOnce(second.promise);
    const handle = render("en");
    try {
      await settle();
      expect(all(handle.container, "[data-widget]")).toHaveLength(2);

      handle.rerender(
        <TransportHost locale="pt-BR" t={createT("pt-BR")} widget={widget} />,
      );
      // Loading at once under the new locale: no English answer stays.
      expect(all(handle.container, "[data-widget]")).toHaveLength(0);
      expect(all(handle.container, '[role="progressbar"]')).toHaveLength(2);
      expect(handle.container.querySelector("h1")?.textContent).toBe(
        createT("pt-BR")("widgets.transport.title"),
      );

      await settle();
      expect(api.next).toHaveBeenCalledTimes(2);
      expect(api.schedules).toHaveBeenCalledTimes(2);
      // The schedule list answered in the new locale; the next boats have not
      // answered yet, and nothing of English is on screen.
      expect(all(handle.container, "[data-widget]")).toHaveLength(1);
      expect(seen.schedules.at(-1)?.locale).toBe("pt-BR");
      expect(seen.next.every((handed) => handed.locale === "en")).toBe(true);

      act(() => {
        second.resolve(NEXT);
      });
      await settle();
      expect(seen.next.at(-1)?.locale).toBe("pt-BR");
      expect(all(handle.container, "[data-widget]")).toHaveLength(2);
    } finally {
      handle.unmount();
    }
  });
});
