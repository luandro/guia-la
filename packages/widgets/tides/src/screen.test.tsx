// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ApiResult } from "@guia-la/api-client";
import type { TideData } from "@guia-la/contracts";
import { renderWithTheme } from "@guia-la/testing/render";
import { defineWidget } from "@guia-la/widget-sdk";
import {
  __GUIA_WIDGET_TIDES__,
  TIDE_DEADLINE_MS,
  TidesScreen,
  type TideLoader,
  useTides,
  manifest,
} from "@guia-la/widgets-tides";
import { act } from "react";
import { Linking, Platform } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  availableDay,
  FIXTURE_SOURCE,
  FIXTURE_STATION,
  networkFailure,
  noSeries,
  providerFailed,
  tableDay,
} from "./fixtures";

const LOCALES = ["en", "pt-BR", "es", "fr", "nl", "de"];

const catalog = (locale: string) =>
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, "..", "locales", `${locale}.json`),
      "utf8",
    ),
  ) as Record<string, unknown>;

const lookup = (tree: Record<string, unknown>, key: string): unknown =>
  key
    .split(".")
    .reduce<unknown>(
      (current, part) =>
        current && typeof current === "object"
          ? (current as Record<string, unknown>)[part]
          : undefined,
      tree,
    );

/** Echoes the key and its interpolated values, so assertions see both. */
const t = (key: string, params?: Record<string, unknown>) =>
  params === undefined
    ? key
    : `${key}(${Object.entries(params)
        .map(([name, value]) => `${name}=${String(value)}`)
        .join(";")})`;

const textOf = (container: HTMLElement) =>
  (container.textContent ?? "") +
  " " +
  Array.from(container.querySelectorAll("[aria-label]"), (element) =>
    element.getAttribute("aria-label"),
  ).join(" ");

const bars = (container: HTMLElement) =>
  container.querySelectorAll('[data-testid="tide-bar"]');

/** Lets pending promises and the effects they trigger settle. */
const settle = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

describe("tides widget consumer", () => {
  it("exports its sentinel", () => {
    expect(__GUIA_WIDGET_TIDES__).toBe(true);
  });

  it("exports a valid manifest for this widget", () => {
    expect(defineWidget(manifest).id).toBe("tides");
  });

  it("declares namespaced strings translated in all six locales", () => {
    expect(manifest.stringKeys.length).toBeGreaterThan(0);
    for (const key of manifest.stringKeys) {
      expect(key.startsWith("widgets.tides.")).toBe(true);
      for (const locale of LOCALES) {
        const value = lookup(catalog(locale), key);
        expect(value, `${locale}: ${key}`).toEqual(expect.any(String));
        expect((value as string).trim()).not.toBe("");
      }
    }
  });

  it("ships no catalog key the manifest does not declare", () => {
    const flatten = (tree: unknown, prefix = ""): string[] =>
      tree && typeof tree === "object"
        ? Object.entries(tree as Record<string, unknown>).flatMap(
            ([name, value]) =>
              flatten(value, prefix === "" ? name : `${prefix}.${name}`),
          )
        : [prefix];
    for (const locale of LOCALES) {
      expect(flatten(catalog(locale)).sort(), locale).toEqual(
        [...manifest.stringKeys].sort(),
      );
    }
  });

  it.each(["loading", "empty", "error", "offline"] as const)(
    "renders the %s placeholder state",
    (state) => {
      const view = renderWithTheme(<TidesScreen state={state} t={t} />);
      try {
        expect(textOf(view.container)).toContain(`widgets.tides.${state}`);
      } finally {
        view.unmount();
      }
    },
  );
});

describe("tides screen with data", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-01-14T15:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const render = (load: () => Promise<ApiResult<TideData>>) =>
    renderWithTheme(<TidesScreen t={t} load={load} locale="en-US" />);

  it("shows a loading state, then the curve with source, station, checked-at and validity", async () => {
    let resolve: (value: ApiResult<TideData>) => void = () => undefined;
    const view = render(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    try {
      expect(textOf(view.container)).toContain("widgets.tides.loading");
      await act(async () => {
        resolve(availableDay);
        await Promise.resolve();
      });
      const text = textOf(view.container);
      expect(text).toContain(`source=${FIXTURE_SOURCE}`);
      expect(text).toContain(`station=${FIXTURE_STATION}`);
      expect(text).toContain("widgets.tides.checked(date=Jan 10, 2027");
      expect(text).toContain("widgets.tides.validUntil(date=Jan 15, 2027");
      expect(text).toContain("widgets.tides.curveHeading(date=Jan 14, 2027");
      expect(text).toContain("widgets.tides.high");
      expect(text).toContain("widgets.tides.low");
      expect(bars(view.container)).toHaveLength(24);
      expect(text).not.toContain("widgets.tides.unavailable");
      // axe aria-prohibited-attr: a label needs a role that permits one.
      for (const bar of bars(view.container)) {
        expect(bar.getAttribute("role")).toBe("img");
      }
      for (const labelled of view.container.querySelectorAll("[aria-label]")) {
        expect(labelled.getAttribute("role"), labelled.outerHTML).not.toBe(
          null,
        );
      }
    } finally {
      view.unmount();
    }
  });

  it("lists a published table as highs and lows with where they hold, and draws no bars", async () => {
    const view = render(async () => tableDay);
    try {
      await settle();
      const rows = [...view.container.querySelectorAll('[role="listitem"]')];
      expect(rows.map((row) => row.textContent)).toEqual([
        "02:10widgets.tides.highwidgets.tides.height(height=3.40)",
        "08:20widgets.tides.lowwidgets.tides.height(height=0.55)",
        "14:35widgets.tides.highwidgets.tides.height(height=3.20)",
        "20:50widgets.tides.lowwidgets.tides.height(height=0.60)",
      ]);
      expect(bars(view.container)).toHaveLength(0);
      const text = textOf(view.container);
      for (const part of [
        "widgets.tides.curveHeading(date=Jan 14, 2027",
        "widgets.tides.tableStation(station=Fixture Point)",
        "widgets.tides.tableDiffers",
        "widgets.tides.notForNavigation",
        // The day it was checked: no hour is known.
        "widgets.tides.checked(date=Jan 10, 2027)",
        "widgets.tides.validUntil(date=Jan 15, 2027",
      ]) {
        expect(text).toContain(part);
      }
      expect(text).not.toContain("widgets.tides.chartLabel");
    } finally {
      view.unmount();
    }
  });

  it("links a table's credit to the table and to its license", async () => {
    const view = render(async () => tableDay);
    try {
      await settle();
      const links = [...view.container.querySelectorAll("a")];
      expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual(
        [
          [
            "widgets.tides.tableSource(publisher=Synthetic tide office (not real data))",
            "https://example.invalid/tide-tables",
          ],
          [
            "widgets.tides.tableLicense(license=CC0-1.0)",
            "https://example.invalid/license",
          ],
        ],
      );
      expect(links[0]?.getAttribute("rel")).toContain("noopener");
    } finally {
      view.unmount();
    }
  });

  it("opens a table's credit from a phone app, where there are no anchors", async () => {
    const os = Platform.OS;
    const open = vi
      .spyOn(Linking, "openURL")
      .mockRejectedValue(new Error("no"));
    Platform.OS = "android";
    const view = render(async () => tableDay);
    try {
      await settle();
      expect(view.container.querySelectorAll("a")).toHaveLength(0);
      const link = view.container.querySelector('[role="link"]');
      act(() => (link as HTMLElement).click());
      expect(open).toHaveBeenCalledWith("https://example.invalid/tide-tables");
    } finally {
      Platform.OS = os;
      open.mockRestore();
      view.unmount();
    }
  });

  it("takes a table down at local midnight while the screen stays open", async () => {
    vi.setSystemTime(new Date("2027-01-15T02:59:00Z"));
    const view = render(async () => tableDay);
    try {
      await settle();
      expect(textOf(view.container)).toContain("Fixture Point");
      await act(async () => {
        vi.advanceTimersByTime(60_000);
      });
      const text = textOf(view.container);
      expect(text).toContain("widgets.tides.unavailable.expired");
      expect(text).not.toContain("Fixture Point");
    } finally {
      view.unmount();
    }
  });

  it("replaces the curve with unavailable-after once the answer expires while open (legacy #62)", async () => {
    vi.setSystemTime(new Date("2027-01-15T02:59:00Z"));
    const view = render(async () => availableDay);
    try {
      await settle();
      expect(bars(view.container)).toHaveLength(24);
      await act(async () => {
        vi.advanceTimersByTime(60_000);
      });
      const text = textOf(view.container);
      expect(text).toContain(
        "widgets.tides.unavailable.expired(date=Jan 15, 2027, 12:00",
      );
      expect(bars(view.container)).toHaveLength(0);
      expect(text).not.toContain("widgets.tides.high");
    } finally {
      view.unmount();
    }
  });

  it("names a failed fetch of the station and its last good update, with no values", async () => {
    const view = render(async () => providerFailed);
    try {
      await settle();
      const text = textOf(view.container);
      expect(text).toContain("widgets.tides.unavailable.provider_failed");
      expect(text).toContain("widgets.tides.lastGood(date=Jan 10, 2027");
      expect(text).toContain("widgets.tides.noFallback");
      expect(bars(view.container)).toHaveLength(0);
    } finally {
      view.unmount();
    }
  });

  it("omits the last good line when there never was one", async () => {
    const view = render(async () => noSeries);
    try {
      await settle();
      const text = textOf(view.container);
      expect(text).toContain("widgets.tides.unavailable.no_series");
      expect(text).not.toContain("widgets.tides.lastGood");
    } finally {
      view.unmount();
    }
  });

  it("settles a hung request into an error with retry by the deadline, then recovers", async () => {
    const load = vi
      .fn<() => Promise<ApiResult<TideData>>>()
      .mockImplementationOnce(() => new Promise(() => undefined))
      .mockImplementationOnce(async () => availableDay);
    const view = render(load);
    try {
      await act(async () => {
        vi.advanceTimersByTime(TIDE_DEADLINE_MS - 1);
      });
      expect(textOf(view.container)).toContain("widgets.tides.loading");
      await act(async () => {
        vi.advanceTimersByTime(1);
      });
      expect(textOf(view.container)).toContain("widgets.tides.error");
      const retry = view.container.querySelector('[role="button"]');
      expect(retry?.textContent).toContain("widgets.tides.retry");
      act(() => {
        (retry as HTMLElement).click();
      });
      await settle();
      expect(textOf(view.container)).toContain(`source=${FIXTURE_SOURCE}`);
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      view.unmount();
    }
  });

  it.each([
    ["an unreachable API", async () => networkFailure],
    [
      "a rejected request",
      async (): Promise<ApiResult<TideData>> => {
        throw new Error("boom");
      },
    ],
  ])("shows the error with retry for %s", async (_name, load) => {
    const view = render(load);
    try {
      await settle();
      expect(textOf(view.container)).toContain("widgets.tides.error");
      expect(textOf(view.container)).toContain("widgets.tides.retry");
    } finally {
      view.unmount();
    }
  });

  it("restarts the read when the loader changes and drops the previous one's answer", async () => {
    let firstResolve: (value: ApiResult<TideData>) => void = () => undefined;
    const first = () =>
      new Promise<ApiResult<TideData>>((done) => {
        firstResolve = done;
      });
    const second = vi.fn(async (): Promise<ApiResult<TideData>> => noSeries);
    const view = renderWithTheme(
      <TidesScreen t={t} load={first} locale="en-US" />,
    );
    try {
      view.rerender(<TidesScreen t={t} load={second} locale="en-US" />);
      await settle();
      expect(second).toHaveBeenCalledTimes(1);
      expect(textOf(view.container)).toContain(
        "widgets.tides.unavailable.no_series",
      );
      await act(async () => {
        firstResolve(availableDay);
        await Promise.resolve();
      });
      expect(textOf(view.container)).not.toContain(FIXTURE_SOURCE);
    } finally {
      view.unmount();
    }
  });

  it("draws at most 48 bars for a day sampled every 10 minutes, so the chart fits a narrow card", async () => {
    if (!availableDay.ok || !availableDay.data.data_available)
      throw new Error("fixture is an available day");
    const dense: ApiResult<TideData> = {
      ...availableDay,
      data: {
        ...availableDay.data,
        points: Array.from({ length: 144 }, (_, i) => {
          const hour = Math.floor(i / 6);
          const minute = (i % 6) * 10;
          const at = new Date(Date.UTC(2027, 0, 14, hour + 3, minute));
          return {
            at: at.toISOString(),
            local_time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
            height_m:
              Math.round(
                (1.8 + 1.4 * Math.cos((2 * Math.PI * (i / 6 - 2.3)) / 12.42)) *
                  100,
              ) / 100,
          };
        }),
      },
    };
    const view = render(async () => dense);
    try {
      await settle();
      const drawn = bars(view.container);
      expect(drawn.length).toBeGreaterThan(0);
      expect(drawn.length).toBeLessThanOrEqual(48);
      expect(drawn[0]?.getAttribute("aria-label")).toContain("time=00:00");
    } finally {
      view.unmount();
    }
  });

  it("never renders the previous loader's curve after the loader changes", async () => {
    const seen: string[] = [];
    function Probe({ load }: { load: TideLoader }) {
      const { view } = useTides(load);
      seen.push(view.kind === "curve" ? view.source : view.kind);
      return null;
    }
    const first = async (): Promise<ApiResult<TideData>> => availableDay;
    const second = () => new Promise<ApiResult<TideData>>(() => undefined);
    const view = renderWithTheme(<Probe load={first} />);
    try {
      await settle();
      expect(seen.at(-1)).toBe(FIXTURE_SOURCE);
      seen.length = 0;
      view.rerender(<Probe load={second} />);
      await settle();
      expect(seen.length).toBeGreaterThan(0);
      expect(seen).not.toContain(FIXTURE_SOURCE);
    } finally {
      view.unmount();
    }
  });

  it("ignores a late answer from a request the deadline already gave up on", async () => {
    let lateResolve: (value: ApiResult<TideData>) => void = () => undefined;
    const view = render(
      () =>
        new Promise((done) => {
          lateResolve = done;
        }),
    );
    try {
      await act(async () => {
        vi.advanceTimersByTime(TIDE_DEADLINE_MS);
      });
      await act(async () => {
        lateResolve(availableDay);
        await Promise.resolve();
      });
      expect(textOf(view.container)).toContain("widgets.tides.error");
      expect(textOf(view.container)).not.toContain(FIXTURE_SOURCE);
    } finally {
      view.unmount();
    }
  });
});
