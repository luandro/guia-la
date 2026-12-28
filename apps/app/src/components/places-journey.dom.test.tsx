// @vitest-environment happy-dom
import { act, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  resolveContent,
  type DestinationData,
  type Result,
} from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";
import { networkFail } from "@guia-la/testing/network";
import { renderWithTheme } from "@guia-la/testing/render";
import { withBelemClock } from "@guia-la/testing/clock";

import { createT } from "@/i18n";

/**
 * Destination journey matrix (Phase 05, PR 05-2).
 *
 * Failure class served: the real screen ships states nobody exercised in the
 * DOM — a spinner that never resolves (legacy #60), an error without a retry
 * that returns to loading, an offline hint that hides content (legacy #66),
 * or a deadline that never fires. The suite renders the actual Places list
 * (app route + hook + reducer + primitives) with the data seam mocked, so it
 * asserts the states the app produces rather than a test-only surface.
 *
 * `networkFail` supplies the down and hanging loads the fixture seam will
 * return once it becomes a network source (Phase 07); the hook already runs
 * every load through the deadline driver. The 8 s deadline is advanced with
 * fake timers pinned to America/Belem by `withBelemClock`.
 */

// Force reduced motion so the loading skeletons never pulse: the animation
// frames are irrelevant to the states under test and would make the fake
// clock walk hundreds of frames. This is a real OS preference, not a
// behaviour being mocked.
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

const harness = vi.hoisted(() => {
  const state = {
    /** Returned in order; the seed consumes the first entry. */
    queue: [] as unknown[],
    fallback: undefined as unknown,
    calls: 0,
    online: true,
    /** What the address holds after the "?". */
    params: {},
  };
  return {
    state,
    load: () => {
      state.calls += 1;
      return state.queue.length > 0 ? state.queue.shift() : state.fallback;
    },
  };
});

// The fixture seam is mocked (not the hook): getJourneyDataset is called once
// to seed the reducer and again by the attempt driver. A leading `undefined`
// seeds the real bounded-loading state, then the queue decides what each
// attempt does.
vi.mock("@/data/destination", () => ({
  getJourneyDataset: () => harness.load(),
}));

vi.mock("@/lib/net", () => ({
  isOnline: () => harness.state.online,
  subscribeOnline: () => () => {},
}));

// Every destination's widgets, whatever profile was composed last.
vi.mock("@/generated/registry", async () => ({
  registry: (await import("@guia-la/testing/widgets")).flagshipRegistry,
}));

vi.mock("expo-image", async () => {
  const { createElement } = await import("react");
  return {
    Image: ({ alt }: { alt?: string }) => createElement("img", { alt }),
  };
});
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

// Keep the exported anchors the list relies on (SEO/raw HTML) without pulling
// expo-router's native navigator into the DOM test.
vi.mock("expo-router", async () => {
  const { cloneElement } = await import("react");
  return {
    Link: ({ href, children }: { href?: unknown; children?: ReactNode }) =>
      cloneElement(children as ReactElement<{ href?: unknown }>, { href }),
    useLocalSearchParams: () => ({ locale: "en", ...harness.state.params }),
    useRouter: () => ({
      setParams: (params: object) => {
        harness.state.params = params;
      },
    }),
  };
});

const { default: PlacesList } = await import("@/app/[locale]/places/index");
const { LOAD_DEADLINE_MS } = await import("@/state/journey");

const t = createT("en");

const destination = loadFixture("cotijuba", "destination");
const categories = loadFixture("cotijuba", "categories");
const places = loadFixture("cotijuba", "places");
const filled: DestinationData = { destination, categories, places };
const filledResult: Result<DestinationData> = { ok: true, value: filled };
const emptyResult: Result<DestinationData> = {
  ok: true,
  value: { ...filled, places: [] },
};

/** Every link of the list, in order: top, places, other screens, privacy. */
const LINKS = [
  "/",
  "/en/places",
  "/en/widgets/places",
  ...places.map((place) => `/en/places/${place.slug}`),
  "/en/widgets/local-services",
  "/en/widgets/tides",
  "/en/widgets/transport",
  "/en/privacy",
];

function hrefs(container: HTMLElement): (string | null)[] {
  return [...container.querySelectorAll("a")].map((link) =>
    link.getAttribute("href"),
  );
}

function byRole(container: HTMLElement, role: string): Element | null {
  return container.querySelector(`[role="${role}"]`);
}

function h1s(container: HTMLElement): Element[] {
  return [...container.querySelectorAll("h1")];
}

function retryButton(container: HTMLElement): HTMLElement | null {
  return byRole(container, "button") as HTMLElement | null;
}

/** Flush the promise-continuation load and React's resulting render. */
async function settle(): Promise<void> {
  for (let tick = 0; tick < 3; tick += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

beforeEach(() => {
  harness.state.queue = [];
  harness.state.fallback = filledResult;
  harness.state.calls = 0;
  harness.state.online = true;
  harness.state.params = {};
});

describe("places journey state matrix", () => {
  it("renders loaded content as the page's one h1, the count and every link by address", async () => {
    const handle = renderWithTheme(<PlacesList />);
    try {
      await settle();

      const headings = h1s(handle.container);
      expect(headings).toHaveLength(1);
      expect(headings[0]?.textContent).toBe(
        t("places.listTitle", { destination: destination.name }),
      );
      expect(handle.container.textContent).toContain(
        t("places.count", { count: places.length }),
      );

      expect(hrefs(handle.container)).toEqual(LINKS);
      // Content renders the localized name, not the fixture id or raw JSON.
      for (const place of places) {
        const content = resolveContent(place, "en", destination.defaultLocale);
        expect(handle.container.textContent).toContain(content.name);
      }

      expect(byRole(handle.container, "progressbar")).toBeNull();
      expect(byRole(handle.container, "alert")).toBeNull();
    } finally {
      handle.unmount();
    }
  });

  it("renders an empty fixture as an explained empty state, not a spinner over nothing", async () => {
    harness.state.fallback = emptyResult;
    const handle = renderWithTheme(<PlacesList />);
    try {
      await settle();

      const headings = h1s(handle.container);
      expect(headings).toHaveLength(1);
      expect(headings[0]?.textContent).toBe(t("places.empty"));
      expect(handle.container.textContent).toContain(t("places.emptyDetail"));
      expect(handle.container.querySelectorAll("a")).toHaveLength(0);
      expect(byRole(handle.container, "progressbar")).toBeNull();
    } finally {
      handle.unmount();
    }
  });

  it("turns a down load into the visible load error with a retry control", async () => {
    const down = networkFail("down");
    harness.state.queue = [undefined, down("fixture://places")];
    const handle = renderWithTheme(<PlacesList />);
    try {
      await settle();

      expect(byRole(handle.container, "alert")).not.toBeNull();
      expect(h1s(handle.container)).toHaveLength(1);
      expect(handle.container.textContent).toContain(t("places.errorTitle"));
      expect(handle.container.textContent).toContain(t("places.errorDetail"));
      expect(retryButton(handle.container)?.getAttribute("aria-label")).toBe(
        t("common.retry"),
      );
      expect(byRole(handle.container, "progressbar")).toBeNull();
    } finally {
      handle.unmount();
    }
  });

  it("turns a load still pending at the 8 s deadline into the timeout error", async () => {
    expect(LOAD_DEADLINE_MS).toBe(8_000);
    await withBelemClock("2026-12-31T21:30", async () => {
      const hang = networkFail("hang");
      harness.state.queue = [undefined, hang("fixture://places")];
      const handle = renderWithTheme(<PlacesList />);
      try {
        await act(async () => {
          await Promise.resolve();
        });
        expect(byRole(handle.container, "progressbar")).not.toBeNull();
        expect(byRole(handle.container, "alert")).toBeNull();

        await act(async () => {
          await vi.advanceTimersByTimeAsync(LOAD_DEADLINE_MS - 1);
        });
        expect(byRole(handle.container, "progressbar")).not.toBeNull();
        expect(byRole(handle.container, "alert")).toBeNull();

        await act(async () => {
          await vi.advanceTimersByTimeAsync(1);
        });
        expect(byRole(handle.container, "alert")).not.toBeNull();
        expect(h1s(handle.container)).toHaveLength(1);
        expect(handle.container.textContent).toContain(t("places.timeout"));
        expect(handle.container.textContent).not.toContain(
          t("places.errorDetail"),
        );
        expect(byRole(handle.container, "progressbar")).toBeNull();
        expect(retryButton(handle.container)?.getAttribute("aria-label")).toBe(
          t("common.retry"),
        );
      } finally {
        handle.unmount();
      }
    });
  });

  it("retry returns to loading immediately and runs a new attempt", async () => {
    const down = networkFail("down");
    // seed -> loading, first attempt fails, retry succeeds with the fixtures.
    harness.state.queue = [undefined, down("fixture://places"), filledResult];
    const handle = renderWithTheme(<PlacesList />);
    try {
      await settle();
      expect(byRole(handle.container, "alert")).not.toBeNull();
      expect(harness.state.calls).toBe(2);

      const button = retryButton(handle.container);
      expect(button).not.toBeNull();
      act(() => {
        button?.click();
      });

      // The retry dispatches immediately: the error is gone and loading is
      // visible before the new attempt resolves.
      expect(byRole(handle.container, "alert")).toBeNull();
      expect(byRole(handle.container, "progressbar")).not.toBeNull();
      expect(h1s(handle.container)).toHaveLength(0);

      await settle();
      expect(h1s(handle.container)).toHaveLength(1);
      expect(h1s(handle.container)[0]?.textContent).toBe(
        t("places.listTitle", { destination: destination.name }),
      );
      expect(harness.state.calls).toBe(3);
      expect(byRole(handle.container, "alert")).toBeNull();
      expect(byRole(handle.container, "progressbar")).toBeNull();
    } finally {
      handle.unmount();
    }
  });

  it("shows the offline hint without hiding the loaded content", async () => {
    harness.state.online = false;
    const handle = renderWithTheme(<PlacesList />);
    try {
      await settle();

      const status = byRole(handle.container, "status");
      expect(status).not.toBeNull();
      expect(status?.textContent).toBe(t("common.offlineHint"));
      // Offline is a hint, never a gate (legacy #66): the list still renders.
      expect(h1s(handle.container)).toHaveLength(1);
      expect(hrefs(handle.container)).toEqual(LINKS);
    } finally {
      handle.unmount();
    }
  });

  it("leaves the status region empty while online", async () => {
    const handle = renderWithTheme(<PlacesList />);
    try {
      await settle();

      const status = byRole(handle.container, "status");
      expect(status).not.toBeNull();
      expect(status?.textContent).toBe("");
      expect(h1s(handle.container)).toHaveLength(1);
    } finally {
      handle.unmount();
    }
  });
});

describe("search and kinds", () => {
  const list = <PlacesList />;
  const open = async (params: object = {}) => {
    harness.state.params = params;
    const handle = renderWithTheme(list);
    await settle();
    const find = (id: string) =>
      handle.container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    return {
      ...handle,
      find,
      names: () =>
        [...handle.container.querySelectorAll('a[data-testid^="place-"]')].map(
          (link) => link.getAttribute("href")?.split("/").at(-1),
        ),
      press: async (id: string) => {
        act(() => find(id)!.click());
        // The address changed; the router would render the page again.
        handle.rerender(<PlacesList />);
        await settle();
      },
      type: (text: string) => {
        const field = find("places-search") as HTMLInputElement;
        act(() => {
          Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            "value",
          )!.set!.call(field, text);
          field.dispatchEvent(new Event("input", { bubbles: true }));
        });
      },
    };
  };
  const of = (kind: string) =>
    places.filter(({ category }) => category === kind).map(({ slug }) => slug);

  it("finds a place by its text, and says how many there are", async () => {
    const page = await open();
    page.type("NORTHERN tip");
    expect(page.names()).toEqual(["praia-da-ponta-norte"]);
    expect(page.container.textContent).toContain("1 place");
    page.unmount();
  });

  it("offers a way out when nothing matches", async () => {
    const page = await open();
    page.type("museum");
    expect(page.names()).toEqual([]);
    expect(page.container.textContent).toContain(t("places.noMatch"));
    const clear = [
      ...page.container.querySelectorAll<HTMLElement>('[role="button"]'),
    ].find((button) => button.textContent === t("places.clear"));
    act(() => clear!.click());
    expect(page.names()).toHaveLength(places.length);
    page.unmount();
  });

  it("shows one kind, keeps it in the address and takes it to the map", async () => {
    const page = await open();
    await page.press("kind-beach");
    expect(harness.state.params).toEqual({ kind: "beach" });
    expect(page.names()).toEqual(of("beach"));
    expect(page.find("kind-beach")?.getAttribute("aria-checked")).toBe("true");
    expect(page.find("map-link")?.getAttribute("href")).toBe(
      "/en/widgets/places?kind=beach",
    );
    await page.press("kind-all");
    expect(page.names()).toHaveLength(places.length);
    page.unmount();
  });

  it("opens filtered from a link, and whole from a link it doesn't know", async () => {
    const stays = await open({ kind: "stay" });
    expect(stays.names()).toEqual(of("stay"));
    stays.unmount();
    const unknown = await open({ kind: "casino" });
    expect(unknown.names()).toHaveLength(places.length);
    unknown.unmount();
  });

  it("offers only kinds that have a place", async () => {
    const page = await open();
    const kinds = new Set(places.map(({ category }) => category));
    expect(page.container.querySelectorAll('[role="radio"]')).toHaveLength(
      kinds.size + 1,
    );
    page.unmount();
  });

  it.each(["culture", "attraction", "service"])(
    "filters the list by the new kind %s and carries ?kind= to the map",
    async (kind) => {
      const page = await open();
      expect(page.find(`kind-${kind}`)).not.toBeNull();
      await page.press(`kind-${kind}`);
      expect(harness.state.params).toEqual({ kind });
      expect(page.names()).toEqual(of(kind));
      expect(page.names().length).toBeGreaterThan(0);
      expect(page.find("map-link")?.getAttribute("href")).toBe(
        `/en/widgets/places?kind=${kind}`,
      );
      page.unmount();
    },
  );
});
