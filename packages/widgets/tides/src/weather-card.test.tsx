// @vitest-environment happy-dom
import type { ApiResult } from "@guia-la/api-client";
import type { TideData } from "@guia-la/contracts";
import { renderWithTheme } from "@guia-la/testing/render";
import { TidesScreen, WeatherCard } from "@guia-la/widgets-tides";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import en from "../locales/en.json";
import { availableDay, providerFailed } from "./fixtures";

const t = (key: string, params?: Record<string, unknown>) =>
  params === undefined ? key : `${key}(${JSON.stringify(params)})`;

const textOf = (container: HTMLElement) =>
  (container.textContent ?? "") +
  " " +
  Array.from(container.querySelectorAll("[aria-label]"), (element) =>
    element.getAttribute("aria-label"),
  ).join(" ");

/** Resolves keys against the real English catalog. */
const english = (key: string) =>
  key
    .split(".")
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === "object"
          ? (node as Record<string, unknown>)[part]
          : undefined,
      en,
    ) as string;

describe("weather card (08-4b)", () => {
  it("says weather is unavailable and why, in translated strings", () => {
    const view = renderWithTheme(<WeatherCard t={t} />);
    try {
      const text = textOf(view.container);
      expect(text).toContain("widgets.tides.weather.title");
      expect(text).toContain("widgets.tides.weather.unavailable");
      expect(text).toContain("widgets.tides.weather.noSource");
    } finally {
      view.unmount();
    }
  });

  it("never shows a value: no number, temperature, wind or rain unit", () => {
    const view = renderWithTheme(<WeatherCard t={english} />);
    try {
      const text = textOf(view.container);
      expect(text).not.toMatch(/\d/);
      expect(text).not.toMatch(/°|km\/h|mm|%|\bkt\b|m\/s/);
    } finally {
      view.unmount();
    }
  });

  describe("beside the tide screen", () => {
    // Inside the fixture day's validity, so the curve row really is a curve.
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2027-01-14T15:00:00Z"));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it.each([
      ["a tide curve", availableDay, 24],
      ["an unavailable tide day", providerFailed, 0],
    ])("stays unavailable beside %s", async (_name, result, barCount) => {
      const load = async (): Promise<ApiResult<TideData>> => result;
      const view = renderWithTheme(
        <TidesScreen t={t} load={load} locale="en-US" />,
      );
      try {
        await act(async () => {
          await Promise.resolve();
        });
        expect(
          view.container.querySelectorAll('[data-testid="tide-bar"]'),
        ).toHaveLength(barCount);
        expect(textOf(view.container)).toContain(
          "widgets.tides.weather.unavailable",
        );
      } finally {
        view.unmount();
      }
    });
  });

  it("is not part of the compose placeholder", () => {
    const view = renderWithTheme(<TidesScreen state="empty" t={t} />);
    try {
      expect(textOf(view.container)).not.toContain("widgets.tides.weather");
    } finally {
      view.unmount();
    }
  });
});
