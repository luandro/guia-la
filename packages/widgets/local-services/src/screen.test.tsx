// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderWithTheme } from "@guia-la/testing/render";
import { defineWidget } from "@guia-la/widget-sdk";
import {
  __GUIA_WIDGET_LOCAL_SERVICES__,
  LocalServicesScreen,
  manifest,
} from "@guia-la/widgets-local-services";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";

import { SYNTHETIC_SERVICES } from "./fixture";

const LOCALES = ["en", "pt-BR", "es", "fr", "nl", "de"];
const catalog = (locale: string) =>
  JSON.parse(
    readFileSync(
      join(import.meta.dirname, "..", "locales", `${locale}.json`),
      "utf8",
    ),
  ) as Record<string, unknown>;
const lookup = (tree: unknown, key: string) =>
  key
    .split(".")
    .reduce<unknown>(
      (current, part) =>
        current && typeof current === "object"
          ? (current as Record<string, unknown>)[part]
          : undefined,
      tree,
    );

/** Visible text plus every accessible name in the rendered tree. */
const everything = (container: HTMLElement) =>
  (container.textContent ?? "") +
  " " +
  Array.from(container.querySelectorAll("[aria-label]"), (element) =>
    element.getAttribute("aria-label"),
  ).join(" ");

describe("local-services widget consumer", () => {
  it("exports its sentinel", () => {
    expect(__GUIA_WIDGET_LOCAL_SERVICES__).toBe(true);
  });

  it("exports a valid manifest for this widget", () => {
    expect(defineWidget(manifest).id).toBe("local-services");
  });

  it("declares namespaced strings translated in all six locales", () => {
    expect(manifest.stringKeys.length).toBeGreaterThan(0);
    for (const key of manifest.stringKeys) {
      expect(key.startsWith("widgets.local-services.")).toBe(true);
      for (const locale of LOCALES) {
        const value = lookup(catalog(locale), key);
        expect(value, `${locale}: ${key}`).toEqual(expect.any(String));
        expect((value as string).trim()).not.toBe("");
      }
    }
  });

  it("catalogs hold exactly the declared keys, so a missing one is caught", () => {
    const declared = manifest.stringKeys
      .map((key) => key.split(".").at(-1))
      .sort();
    for (const locale of LOCALES) {
      const own = lookup(catalog(locale), "widgets.local-services") as Record<
        string,
        string
      >;
      expect(Object.keys(own).sort(), locale).toEqual(declared);
    }
    // Red case: a catalog without one declared key fails the lookup above.
    const broken = structuredClone(catalog("en")) as {
      widgets: { "local-services": Record<string, string> };
    };
    delete broken.widgets["local-services"].call;
    expect(lookup(broken, "widgets.local-services.call")).toBeUndefined();
  });

  it.each(["loading", "empty", "error", "offline"] as const)(
    "renders the %s state",
    (state) => {
      const key = `widgets.local-services.${state}`;
      const view = renderWithTheme(
        <LocalServicesScreen state={state} t={(value) => value} />,
      );
      try {
        expect(everything(view.container)).toContain(key);
      } finally {
        view.unmount();
      }
    },
  );
});

describe("local-services directory", () => {
  it("lists each service with its provenance, and no login or sign-up anywhere", () => {
    const view = renderWithTheme(
      <LocalServicesScreen
        state="ready"
        services={SYNTHETIC_SERVICES}
        t={(value) => value}
        locale="en"
      />,
    );
    try {
      const text = everything(view.container);
      for (const service of SYNTHETIC_SERVICES) {
        expect(text).toContain(service.name.value);
        expect(text).toContain(service.summary.value);
      }
      expect(text).toContain("Synthetic Fixture Desk");
      expect(text).toContain("Dec 1, 2026");
      expect(text).toContain("widgets.local-services.machineTranslated");
      expect(text).not.toMatch(/log ?in|sign ?(in|up)|account|password/i);
    } finally {
      view.unmount();
    }
  });

  it("scrolls the directory, so a long list stays reachable on native", () => {
    // Codex review on #161: a plain View clips the cards below the fold.
    const many = Array.from({ length: 12 }, (_, n) => ({
      ...SYNTHETIC_SERVICES[0]!,
      id: "s-" + n,
      slug: "s-" + n,
    }));
    const view = renderWithTheme(
      <LocalServicesScreen
        state="ready"
        services={many}
        t={(value) => value}
        locale="en"
      />,
    );
    try {
      const list = view.container.querySelector(
        '[data-testid="local-services-directory"]',
      );
      expect(list).not.toBeNull();
      expect(getComputedStyle(list!).overflowY).toMatch(/auto|scroll/);
      expect(list!.querySelectorAll("[role=button]").length).toBe(12);
    } finally {
      view.unmount();
    }
  });

  it("offers a call only for a published phone and dials exactly that number on press", () => {
    const onCall = vi.fn();
    const view = renderWithTheme(
      <LocalServicesScreen
        state="ready"
        services={SYNTHETIC_SERVICES}
        t={(value) => value}
        onCall={onCall}
      />,
    );
    try {
      const calls = view.container.querySelectorAll(
        '[data-testid^="local-service-call-"]',
      );
      expect(calls).toHaveLength(2);
      const none = view.container.querySelector(
        '[data-testid="local-service-moto-taxi-vila-sem-contato"]',
      );
      expect(none?.textContent).toContain("widgets.local-services.noContact");
      expect(
        none?.querySelector('[data-testid^="local-service-call-"]'),
      ).toBeNull();
      // Nothing is dialled until the visitor presses.
      expect(onCall).not.toHaveBeenCalled();
      act(() => {
        (calls[0] as HTMLElement).click();
      });
      expect(onCall).toHaveBeenCalledExactlyOnceWith("tel:0000000001");
    } finally {
      view.unmount();
    }
  });

  it("names the call button after the service for screen readers", () => {
    const view = renderWithTheme(
      <LocalServicesScreen
        state="ready"
        services={SYNTHETIC_SERVICES.slice(0, 1)}
        t={(value) => value}
        onCall={() => undefined}
      />,
    );
    try {
      expect(everything(view.container)).toContain(
        `widgets.local-services.call: ${SYNTHETIC_SERVICES[0]?.name.value}`,
      );
    } finally {
      view.unmount();
    }
  });

  it("shows a retry button on error only when a retry exists, and it fires", () => {
    const onRetry = vi.fn();
    const view = renderWithTheme(
      <LocalServicesScreen
        state="error"
        t={(value) => value}
        onRetry={onRetry}
      />,
    );
    try {
      const button = Array.from(
        view.container.querySelectorAll('[role="button"]'),
      ).find((element) =>
        (element.textContent ?? "").includes("widgets.local-services.retry"),
      );
      expect(button).toBeDefined();
      act(() => {
        (button as HTMLElement).click();
      });
      expect(onRetry).toHaveBeenCalledTimes(1);
    } finally {
      view.unmount();
    }
    const bare = renderWithTheme(
      <LocalServicesScreen state="error" t={(value) => value} />,
    );
    try {
      expect(everything(bare.container)).not.toContain(
        "widgets.local-services.retry",
      );
    } finally {
      bare.unmount();
    }
  });

  it("says so honestly when the directory is empty, with an editor hint", () => {
    const view = renderWithTheme(
      <LocalServicesScreen state="ready" services={[]} t={(value) => value} />,
    );
    try {
      const text = everything(view.container);
      expect(text).toContain("widgets.local-services.empty");
      expect(text).toContain("widgets.local-services.emptyHint");
    } finally {
      view.unmount();
    }
  });

  it("story data equals the synthetic Cotijuba fixture", () => {
    const fixture = JSON.parse(
      readFileSync(
        join(import.meta.dirname, "../../../fixtures/cotijuba/services.json"),
        "utf8",
      ),
    ) as { services: unknown };
    expect(SYNTHETIC_SERVICES).toEqual(fixture.services);
  });
});
