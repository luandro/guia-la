// @vitest-environment happy-dom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderWithTheme } from "@guia-la/testing/render";
import { defineWidget } from "@guia-la/widget-sdk";
import {
  __GUIA_WIDGET_PLACES__,
  PlacesScreen,
  manifest,
} from "@guia-la/widgets-places";
import { describe, expect, it } from "vitest";

describe("places widget consumer", () => {
  it("exports its sentinel", () => {
    expect(__GUIA_WIDGET_PLACES__).toBe(true);
  });

  it("exports a valid manifest for this widget", () => {
    expect(defineWidget(manifest).id).toBe("places");
  });

  it("declares namespaced strings translated in every shipped locale", () => {
    expect(manifest.stringKeys.length).toBeGreaterThan(0);
    const localeDir = join(import.meta.dirname, "..", "locales");
    const locales = readdirSync(localeDir)
      .filter((file) => file.endsWith(".json"))
      .map((file) => file.slice(0, -".json".length));
    expect(locales.length).toBeGreaterThan(0);
    for (const key of manifest.stringKeys) {
      expect(key.startsWith("widgets.places.")).toBe(true);
      for (const locale of locales) {
        const catalog = JSON.parse(
          readFileSync(join(localeDir, `${locale}.json`), "utf8"),
        ) as Record<string, unknown>;
        const value = key
          .split(".")
          .reduce<unknown>(
            (current, part) =>
              current && typeof current === "object"
                ? (current as Record<string, unknown>)[part]
                : undefined,
            catalog,
          );
        expect(value, `${locale}: ${key}`).toEqual(expect.any(String));
        expect((value as string).trim()).not.toBe("");
      }
    }
  });

  it.each(["loading", "empty", "error", "offline"] as const)(
    "renders the %s state",
    (state) => {
      const key = `widgets.places.${state}`;
      const view = renderWithTheme(
        <PlacesScreen state={state} t={(value) => value} />,
      );
      try {
        expect(
          (view.container.textContent ?? "") +
            Array.from(
              view.container.querySelectorAll("[aria-label]"),
              (element) => element.getAttribute("aria-label"),
            ).join(" "),
        ).toContain(key);
      } finally {
        view.unmount();
      }
    },
  );
});
