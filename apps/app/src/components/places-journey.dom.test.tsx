// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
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

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

// Keep the exported anchors the list relies on (SEO/raw HTML) without pulling
// expo-router's native navigator into the DOM test.
vi.mock("expo-router", async () => {
  const { createElement } = await import("react");
  return {
    Link: ({ href, children }: { href?: unknown; children?: ReactNode }) =>
      createElement(
        "a",
        { href: typeof href === "string" ? href : undefined },
        children,
      ),
    useLocalSearchParams: () => ({ locale: "en" }),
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

/** Every link of the loaded list, in order: the other screens, the places, the page's own closing link. */
const LINKS = [
  "/en/widgets/local-services",
  "/en/widgets/tides",
  "/en/widgets/transport",
  ...places.map((place) => `/en/places/${place.slug}`),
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
