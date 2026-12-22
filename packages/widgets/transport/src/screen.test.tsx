// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderWithTheme } from "@guia-la/testing/render";
import { defineWidget } from "@guia-la/widget-sdk";
import {
  __GUIA_WIDGET_TRANSPORT__,
  TransportScreen,
  manifest,
} from "@guia-la/widgets-transport";
import { describe, expect, it } from "vitest";

describe("transport widget consumer", () => {
  it("exports its sentinel", () => {
    expect(__GUIA_WIDGET_TRANSPORT__).toBe(true);
  });

  it("exports a valid manifest for this widget", () => {
    expect(defineWidget(manifest).id).toBe("transport");
  });

  it("declares namespaced strings translated in all six locales", () => {
    expect(manifest.stringKeys.length).toBeGreaterThan(0);
    for (const key of manifest.stringKeys) {
      expect(key.startsWith("widgets.transport.")).toBe(true);
      for (const locale of ["en", "pt-BR", "es", "fr", "nl", "de"]) {
        const catalog = JSON.parse(
          readFileSync(
            join(import.meta.dirname, "..", "locales", `${locale}.json`),
            "utf8",
          ),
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
      const key = `widgets.transport.${state}`;
      const view = renderWithTheme(
        <TransportScreen state={state} t={(value) => value} />,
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
