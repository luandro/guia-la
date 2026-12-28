// @vitest-environment happy-dom
import { act, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UI_LOCALES } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";

import { createT } from "@/i18n";

/**
 * The home page and the bottom bar (issues #218, #219), rendered whole with
 * the API stood in. Failure classes served: a page with no times that looks
 * finished, a tide or a boat the API never gave, a link to a page that the
 * destination doesn't have, and text missing in one of the six languages.
 */

const NOW = Date.parse("2026-12-27T17:20:00Z"); // 14:20 on the island

const harness = vi.hoisted(() => ({
  locale: "en",
  pathname: "/en",
  destination: "cotijuba" as "cotijuba" | "serra",
  boats: vi.fn(),
  tides: vi.fn(),
  time: vi.fn(),
  widgets: ["local-services", "places", "tides", "transport"],
  first: "",
}));

vi.mock("@/config/runtime", () => ({
  getAppConfig: () => ({ destinationId: harness.destination }),
}));
vi.mock("@/data/api", () => ({
  hasApi: () => true,
  readNextBoats: (limit: number) => harness.boats(limit),
  readTides: () => harness.tides(),
  readServerTime: () => harness.time(),
}));
vi.mock("@/data/destination", () => ({
  getJourneyDataset: () => ({
    ok: true,
    value: {
      destination: loadFixture(harness.destination, "destination"),
      categories: loadFixture(harness.destination, "categories"),
      places: (
        loadFixture(harness.destination, "places") as { slug: string }[]
      ).toSorted(
        (a, b) =>
          Number(b.slug === harness.first) - Number(a.slug === harness.first),
      ),
    },
  }),
}));
vi.mock("@/lib/visible-widgets", () => ({
  useVisibleWidgets: () =>
    Object.fromEntries(harness.widgets.map((id) => [id, {}])),
}));
vi.mock("@/lib/net", () => ({
  isOnline: () => true,
  subscribeOnline: () => () => {},
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("expo-image", async () => {
  const { createElement } = await import("react");
  return {
    Image: ({ alt }: { alt?: string }) => createElement("img", { alt }),
  };
});
vi.mock("expo-router", async () => {
  const react = await import("react");
  return {
    useLocalSearchParams: () => ({ locale: harness.locale }),
    usePathname: () => harness.pathname,
    Link: ({ href, children }: { href: string; children: ReactNode }) =>
      react.cloneElement(children as ReactElement<{ href?: string }>, { href }),
  };
});

const { default: Home } = await import("@/app/[locale]/index");
const { BottomBar } = await import("./bottom-bar");

const departure = (local_time: string, from: string, to: string) => ({
  schedule_id: `${from}-${local_time}`,
  route_from: from,
  route_to: to,
  operator: "Synthetic",
  departs_at: new Date(`2026-12-27T${local_time}:00-03:00`).toISOString(),
  local_date: "2026-12-27",
  local_time,
  day: "today",
});
const boatData = {
  data_available: true,
  timezone: "America/Belem",
  local_date: "2026-12-27",
  next_service_date: null,
  departures: [
    departure("15:00", "Cotijuba", "Icoaraci"),
    departure("15:30", "Icoaraci", "Cotijuba"),
    departure("18:30", "Cotijuba", "Icoaraci"),
  ],
};
const tideData = {
  ok: true,
  data: {
    data_available: true,
    table: { station: "Ilha do Mosqueiro" },
    points: [
      { at: "2026-12-27T20:30:00.000Z", local_time: "17:30", turn: "high" },
      { at: "2026-12-27T21:00:00.000Z", local_time: "18:00" },
    ],
  },
};

let handle: ReturnType<typeof renderWithTheme> | undefined;
async function render(ui: ReactNode) {
  handle = renderWithTheme(ui);
  for (let i = 0; i < 5; i += 1) await act(async () => {});
  return handle.container;
}
const byId = (root: HTMLElement, id: string) =>
  root.querySelector(`[data-testid="${id}"]`);
const hrefs = (root: ParentNode) =>
  [...root.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(NOW);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  Object.assign(harness, {
    locale: "en",
    pathname: "/en",
    destination: "cotijuba",
    widgets: ["local-services", "places", "tides", "transport"],
    first: "",
  });
  harness.boats.mockReset().mockResolvedValue(boatData);
  harness.tides.mockReset().mockResolvedValue(tideData);
  // The phone's clock is right, unless a test says otherwise.
  harness.time.mockReset().mockImplementation(async () => Date.now());
});
afterEach(() => {
  handle?.unmount();
  handle = undefined;
  vi.restoreAllMocks();
});

describe("home", () => {
  it("opens on the next boat off the island, and the next one back", async () => {
    const page = await render(<Home />);
    expect(byId(page, "next-boat-time")?.textContent).toBe("15:00");
    const boats = byId(page, "next-boats")?.textContent;
    expect(boats).toContain("Next boat to Icoaraci");
    expect(boats).toContain("in 40 min");
    expect(boats).toContain("From Icoaraci to Cotijuba: 15:30");
    expect(harness.boats).toHaveBeenCalledWith(20);
  });

  it.each([
    ["three hours ahead", 3 * 3_600_000],
    ["three hours behind", -3 * 3_600_000],
    ["a day ahead", 24 * 3_600_000],
  ])("counts from the server's time on a phone %s", async (_, wrong) => {
    vi.mocked(Date.now).mockReturnValue(NOW + wrong);
    harness.time.mockResolvedValue(NOW);
    const page = await render(<Home />);
    expect(byId(page, "next-boat-time")?.textContent).toBe("15:00");
    expect(byId(page, "next-boats")?.textContent).toContain("in 40 min");
    expect(byId(page, "river-strip")?.getAttribute("aria-label")).toContain(
      "Boats 15:00, Boats 18:30, high tide 17:30",
    );
    expect(harness.boats).toHaveBeenCalledTimes(1);
  });

  it("shows the times and counts nothing while the server's time is unknown", async () => {
    vi.mocked(Date.now).mockReturnValue(NOW + 3 * 3_600_000);
    harness.time.mockRejectedValue(new Error("down"));
    const page = await render(<Home />);
    expect(byId(page, "next-boat-time")?.textContent).toBe("15:00");
    expect(byId(page, "next-boats")?.textContent).not.toMatch(/\bin \d/);
    expect(byId(page, "river-strip")).toBeNull();
  });

  it("asks for the time and the boats again when the phone's clock is changed", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      harness.time.mockResolvedValue(NOW);
      const page = await render(<Home />);
      vi.mocked(Date.now).mockReturnValue(NOW + 2 * 3_600_000);
      await act(async () => vi.advanceTimersByTime(15_000));
      for (let i = 0; i < 5; i += 1) await act(async () => {});
      expect(harness.time).toHaveBeenCalledTimes(2);
      expect(harness.boats).toHaveBeenCalledTimes(2);
      expect(byId(page, "next-boats")?.textContent).toContain("in 40 min");
    } finally {
      vi.useRealTimers();
    }
  });

  it("brings back no boat that left when the time is lost and nothing answers", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      const page = await render(<Home />);
      harness.boats.mockRejectedValue(new Error("down"));
      harness.time.mockRejectedValue(new Error("down"));
      vi.mocked(Date.now).mockReturnValue(NOW + 2 * 3_600_000);
      await act(async () => vi.advanceTimersByTime(15_000));
      for (let i = 0; i < 5; i += 1) await act(async () => {});
      expect(byId(page, "next-boat-time")).toBeNull();
      expect(byId(page, "river")?.textContent).toContain(
        "The boat times didn't load.",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks for the time again when one request never ends", async () => {
    vi.useFakeTimers();
    try {
      vi.spyOn(Date, "now").mockReturnValue(NOW);
      harness.time.mockReturnValueOnce(new Promise(() => {}));
      const page = await render(<Home />);
      expect(byId(page, "river-strip")).toBeNull();
      await act(async () => vi.advanceTimersByTimeAsync(20_000));
      expect(harness.time.mock.calls.length).toBeGreaterThan(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads again when midnight passes before the first answer about the time", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    try {
      let answer: (time: number) => void = () => {};
      harness.time.mockReturnValueOnce(
        new Promise<number>((resolve) => (answer = resolve)),
      );
      await render(<Home />);
      expect(harness.boats).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(3_000);
      await act(async () => answer(Date.parse("2026-12-28T03:00:01Z")));
      for (let i = 0; i < 5; i += 1) await act(async () => {});
      expect(harness.boats).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("names the rest of the day aloud, with the tide's station", async () => {
    const page = await render(<Home />);
    expect(byId(page, "river-strip")?.getAttribute("aria-label")).toBe(
      "Later today on the river, Boats 15:00, Boats 18:30, high tide 17:30",
    );
    expect(page.textContent).toContain(
      "Tide times for Ilha do Mosqueiro. Not for navigation.",
    );
  });

  it("keeps the boats when the tide doesn't answer", async () => {
    harness.tides.mockRejectedValue(new Error("down"));
    const page = await render(<Home />);
    expect(byId(page, "next-boat-time")?.textContent).toBe("15:00");
    expect(page.textContent).not.toContain("high tide");
    expect(page.textContent).not.toContain("Not for navigation");
  });

  it("says that the boats didn't load, and tries again when asked", async () => {
    harness.boats.mockRejectedValueOnce(new Error("down"));
    const page = await render(<Home />);
    expect(byId(page, "river")?.textContent).toContain(
      "The boat times didn't load.",
    );
    expect(byId(page, "next-boat-time")).toBeNull();
    // The rest of the page is there all the same.
    expect(byId(page, "drawn-map")).not.toBeNull();
    const retry = page.querySelector<HTMLElement>('[role="button"]')!;
    expect(retry.textContent).toBe("Try again");
    await act(async () => retry.click());
    for (let i = 0; i < 5; i += 1) await act(async () => {});
    expect(byId(page, "next-boat-time")?.textContent).toBe("15:00");
  });

  it("asks for more boats when the ones it was given have left", async () => {
    vi.useFakeTimers({
      toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"],
    });
    // Both ways of counting time agree: the phone was awake all along.
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    try {
      const page = await render(<Home />);
      vi.mocked(Date.now).mockReturnValue(Date.parse("2026-12-27T21:31:00Z"));
      await act(async () => vi.advanceTimersByTime(15_000));
      expect(harness.boats).toHaveBeenCalledTimes(1);
      harness.boats.mockResolvedValue({
        ...boatData,
        departures: [departure("19:30", "Cotijuba", "Icoaraci")],
      });
      await act(async () => vi.advanceTimersByTime(120_000));
      for (let i = 0; i < 5; i += 1) await act(async () => {});
      expect(harness.boats).toHaveBeenCalledTimes(2);
      expect(byId(page, "next-boat-time")?.textContent).toBe("19:30");
    } finally {
      vi.useRealTimers();
    }
  });

  it("asks again when the island's day changes, not when it is midnight elsewhere", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    // Both ways of counting time agree: the phone was awake all along.
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    try {
      await render(<Home />);
      const tick = async (iso: string) => {
        vi.mocked(Date.now).mockReturnValue(Date.parse(iso));
        await act(async () => vi.advanceTimersByTime(15_000));
        for (let i = 0; i < 5; i += 1) await act(async () => {});
      };
      await tick("2026-12-28T00:30:00Z"); // 21:30 on the island
      expect(harness.boats).toHaveBeenCalledTimes(1);
      await tick("2026-12-28T03:00:10Z"); // midnight on the island
      expect(harness.boats).toHaveBeenCalledTimes(2);
      expect(harness.tides).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows no time when the timetable has ended", async () => {
    harness.boats.mockResolvedValue({
      ...boatData,
      data_available: false,
      reason: "schedule_expired",
      departures: [],
    });
    harness.tides.mockResolvedValue({ ok: false });
    const page = await render(<Home />);
    expect(byId(page, "river")?.textContent).toContain(
      "No boat times to show right now.",
    );
    expect(byId(page, "river-strip")).toBeNull();
  });

  it("looks again when the timetable that had ended is back", async () => {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"],
    });
    try {
      harness.boats.mockResolvedValueOnce({
        ...boatData,
        data_available: false,
        reason: "schedule_invalid",
        departures: [],
      });
      const page = await render(<Home />);
      const before = byId(page, "river")?.textContent;
      expect(before).toContain("No boat times to show right now.");
      // Another answer like it: the page asks behind what it shows.
      let answer!: () => void;
      harness.boats.mockImplementationOnce(
        () => new Promise((_, reject) => (answer = () => reject(new Error()))),
      );
      await act(async () => vi.advanceTimersByTime(120_000));
      expect(byId(page, "river")?.textContent).toBe(before);
      await act(async () => answer());
      expect(byId(page, "river")?.textContent).toBe(before);
      await act(async () => vi.advanceTimersByTime(120_000));
      for (let i = 0; i < 5; i += 1) await act(async () => {});
      expect(byId(page, "next-boat-time")?.textContent).toBe("15:00");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the time of a boat at the end of the strip in sight", async () => {
    harness.boats.mockResolvedValue({
      ...boatData,
      departures: [departure("23:59", "Cotijuba", "Icoaraci")],
    });
    vi.mocked(Date.now).mockReturnValue(Date.parse("2026-12-27T21:00:00Z"));
    const strip = byId(await render(<Home />), "river-strip")!;
    const time = strip.querySelector<HTMLElement>(
      '[data-testid="strip-time-23:59"]',
    )!;
    expect(time.textContent).toBe("23:59");
    // It ends where the strip ends, however large the visitor's text is.
    expect(Number.parseFloat(time.style.right)).toBe(0);
    expect(time.style.left).toBe("");
  });

  it("keeps a pin at the island's western edge on a small screen", async () => {
    harness.first = "praia-das-garcas";
    const pin = byId(await render(<Home />), "pin-praia-das-garcas");
    const { left, marginLeft } = (pin as HTMLElement).style;
    expect(
      (Number.parseFloat(left) / 100) * 320 + Number.parseFloat(marginLeft),
    ).toBeGreaterThanOrEqual(0);
  });

  it("marks what is not in the visitor's language, as the list does", async () => {
    const t = createT("en");
    const page = await render(<Home />);
    expect(byId(page, "starter-praia-da-ponta-norte")?.textContent).toContain(
      t("common.machineTranslated"),
    );
    harness.first = "praia-do-vento-leste";
    handle?.unmount();
    const other = await render(<Home />);
    expect(byId(other, "starter-praia-do-vento-leste")?.textContent).toContain(
      t("common.showingOriginal", { locale: "pt-BR" }),
    );
  });

  it("links places, the boats, the tides and the street map", async () => {
    const page = await render(<Home />);
    const links = hrefs(page);
    for (const path of [
      "/",
      "/en/places",
      "/en/places/praia-da-ponta-norte",
      "/en/widgets/transport",
      "/en/widgets/tides",
      "/en/widgets/places",
      "/en/privacy",
    ]) {
      expect(links).toContain(path);
    }
    expect(page.textContent).toContain("© OpenStreetMap contributors");
  });

  it("says the language aloud with the letters it shows", async () => {
    const link = byId(await render(<Home />), "language-link");
    expect(link?.textContent).toBe("EN");
    expect(link?.getAttribute("aria-label")).toBe("EN, Language: English");
  });

  it("has no boats, tides or drawn map where the destination has none", async () => {
    harness.destination = "serra";
    harness.widgets = ["places", "trails"];
    const page = await render(<Home />);
    expect(page.querySelector("h1")?.textContent).toBe("Serra Vidraça");
    expect(byId(page, "river")).toBeNull();
    expect(byId(page, "drawn-map")).toBeNull();
    expect(harness.boats).not.toHaveBeenCalled();
    expect(page.textContent).not.toContain("OpenStreetMap");
  });

  it.each(UI_LOCALES)("%s: every line is in the catalog", async (locale) => {
    harness.locale = locale;
    const page = await render(<Home />);
    expect(page.textContent).toContain(createT(locale)("home.start"));
    expect(page.innerHTML).not.toMatch(/(?:home|nav)\.[a-z]|\{\{/i);
  });

  it("shows one tile for each kind with a place, opening the filtered list", async () => {
    const page = await render(<Home />);
    const categories = loadFixture("cotijuba", "categories") as {
      id: string;
    }[];
    const places = loadFixture("cotijuba", "places") as {
      category: string;
    }[];
    const used = categories
      .filter(({ id }) => places.some(({ category }) => category === id))
      .map(({ id }) => id);
    const tiles = [...page.querySelectorAll('[data-testid^="kind-tile-"]')];
    expect(tiles.map((el) => el.getAttribute("data-testid"))).toEqual(
      used.map((id) => `kind-tile-${id}`),
    );
    expect(tiles.map((el) => el.getAttribute("href"))).toEqual(
      used.map((id) => `/en/places?kind=${id}`),
    );
    // Kinds with no place on Cotijuba (e.g. waterfall) do not appear.
    expect(byId(page, "kind-tile-waterfall")).toBeNull();
  });
});

describe("bottom bar", () => {
  it("links the four pages and marks the one that is open", async () => {
    harness.pathname = "/en/places/praia-da-ponta-norte";
    const page = await render(<BottomBar />);
    expect(hrefs(page)).toEqual([
      "/en",
      "/en/places",
      "/en/widgets/transport",
      "/en/widgets/local-services",
    ]);
    const current = page.querySelectorAll('[aria-current="page"]');
    expect([...current].map((a) => a.textContent)).toEqual(["Places"]);
    expect(page.querySelector("nav, [role=navigation]")).not.toBeNull();
  });

  it("leaves out what the destination doesn't have", async () => {
    harness.widgets = ["places", "trails"];
    expect(hrefs(await render(<BottomBar />))).toEqual(["/en", "/en/places"]);
  });

  it("waits until a language is chosen", async () => {
    harness.pathname = "/";
    expect((await render(<BottomBar />)).textContent).toBe("");
  });
});
