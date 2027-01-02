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
import { Linking } from "react-native";
import { describe, expect, it, vi } from "vitest";

import { SYNTHETIC_SERVICES } from "./fixture";
import { Directory } from "./local-services.stories";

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
      expect(
        list!.querySelectorAll('[data-testid^="local-service-call-"]').length,
      ).toBe(12);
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
        '[data-testid="local-service-condutor-c"]',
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

  it("shows one card per driver, with what each one told us", () => {
    const onCall = vi.fn();
    const strings = lookup(catalog("en"), "widgets.local-services") as Record<
      string,
      string
    >;
    const t = (key: string, options: Record<string, string | number> = {}) =>
      (strings[key.split(".").at(-1)!] ?? key).replace(
        /\{\{(\w+)\}\}/g,
        (_, name: string) => String(options[name]),
      );
    const view = renderWithTheme(
      <LocalServicesScreen
        state="ready"
        services={SYNTHETIC_SERVICES}
        t={t}
        onCall={onCall}
        locale="en"
        joinHref="mailto:guide@example.invalid"
        header={<h1>Moto-taxi</h1>}
      />,
    );
    const at = (id: string) =>
      view.container.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    try {
      const every = at("local-service-condutor-a")?.textContent;
      expect(every).toContain("Every day, 06:00 to 20:00");
      expect(every).toContain("Goes to: Ilha toda");
      expect(every).toContain("From R$10, Pix, cash");
      const weekend = at("local-service-condutora-b")?.textContent;
      expect(weekend).toContain("Friday to Sunday, 07:00 to 19:00");
      expect(weekend).toContain("Cash");
      expect(weekend).not.toContain("From");
      // Nothing stands in for what a driver did not say.
      const bare = at("local-service-condutor-c")?.textContent;
      expect(bare).not.toMatch(/Goes to|From|Every day|null|undefined/);

      // WhatsApp only for who uses it, and the host's title is the one h1.
      expect(
        view.container.querySelectorAll(
          '[data-testid^="local-service-whatsapp-"]',
        ),
      ).toHaveLength(1);
      expect(view.container.querySelectorAll("h1")).toHaveLength(1);
      act(() => at("local-service-whatsapp-condutora-b")!.click());
      expect(onCall).toHaveBeenLastCalledWith("https://wa.me/0000000000002");
      act(() => at("local-services-join")!.click());
      expect(onCall).toHaveBeenLastCalledWith("mailto:guide@example.invalid");

      // The filter keeps one kind of vehicle.
      const tabs = view.container.querySelectorAll<HTMLElement>("[role=tab]");
      expect(Array.from(tabs, (tab) => tab.textContent)).toEqual([
        "All",
        "Moto",
        "Motorrete",
      ]);
      act(() => tabs[2]!.click());
      // A screen reader hears that the open tab names the cards under it.
      const panel = view.container.querySelector("[role=tabpanel]")!;
      expect(tabs[2]!.getAttribute("aria-controls")).toBe(panel.id);
      expect(panel.getAttribute("aria-labelledby")).toBe(tabs[2]!.id);
      expect(at("local-service-condutora-b")).not.toBeNull();
      expect(at("local-service-condutor-a")).toBeNull();
    } finally {
      view.unmount();
    }
  });

  it("offers no filter when everyone drives the same, and no way to join without an address", () => {
    const view = renderWithTheme(
      <LocalServicesScreen
        state="ready"
        services={SYNTHETIC_SERVICES.slice(0, 1)}
        t={(value) => value}
      />,
    );
    try {
      expect(view.container.querySelector("[role=tab]")).toBeNull();
      expect(
        view.container.querySelector('[data-testid="local-services-join"]'),
      ).toBeNull();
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

describe("driver contact", () => {
  const driver = SYNTHETIC_SERVICES[1]!;
  const props = {
    state: "ready" as const,
    t: (key: string) => key,
    services: [driver],
  };
  const press = (container: HTMLElement, action = "call") =>
    act(async () => {
      container
        .querySelector<HTMLElement>(
          `[data-testid^="local-service-${action}-"]`,
        )!
        .click();
    });
  const alert = (container: HTMLElement) =>
    container.querySelector('[role="alert"]');
  /** The failure's live region: what Android reads, as RNW renders it. */
  const live = (container: HTMLElement) =>
    container.querySelector<HTMLElement>("[aria-live]");

  it("shows the published email alone when there is no phone", () => {
    const row = {
      ...driver,
      contact: { phone: null, email: "driver@example.invalid" },
    };
    const view = renderWithTheme(
      <LocalServicesScreen {...props} services={[row]} />,
    );
    try {
      expect(view.container.textContent).toContain("driver@example.invalid");
      expect(view.container.textContent).not.toContain("noContact");
      expect(view.container.querySelector('[role="button"]')).toBeNull();
    } finally {
      view.unmount();
    }
  });

  it.each(["call", "whatsapp"])(
    "reports a rejected %s through Linking and clears on success",
    async (action) => {
      const open = vi
        .spyOn(Linking, "openURL")
        .mockRejectedValueOnce(new Error("blocked"))
        .mockResolvedValueOnce(undefined);
      const view = renderWithTheme(<LocalServicesScreen {...props} />);
      try {
        await press(view.container, action);
        expect(alert(view.container)?.textContent).toContain(action + "Failed");
        expect(alert(view.container)?.textContent).toContain(
          driver.contact!.phone,
        );
        await press(view.container, action);
        expect(alert(view.container)).toBeNull();
      } finally {
        open.mockRestore();
        view.unmount();
      }
    },
  );

  it("announces a failure inside a live region that was mounted empty before it", async () => {
    const open = vi
      .spyOn(Linking, "openURL")
      .mockRejectedValueOnce(new Error("blocked"))
      .mockResolvedValueOnce(undefined);
    const view = renderWithTheme(<LocalServicesScreen {...props} />);
    try {
      // Android reads a change only in a live region that already existed:
      // one that mounts together with its message may stay silent.
      const region = live(view.container);
      expect(region).not.toBeNull();
      expect(region!.textContent).toBe("");
      // Assertive is the level role="alert" implies. RNW renders the prop
      // as aria-live, which overrides that level: polite would queue the
      // web alert instead of interrupting.
      expect(region!.getAttribute("aria-live")).toBe("assertive");
      expect(alert(view.container)).toBeNull();
      await press(view.container);
      // The message lands in that same region, which is now the alert.
      expect(alert(view.container)).toBe(region);
      expect(region!.textContent).toContain("callFailed");
      await press(view.container);
      // A success clears the message and keeps the region for the next one.
      expect(alert(view.container)).toBeNull();
      expect(live(view.container)).toBe(region);
      expect(region!.textContent).toBe("");
    } finally {
      open.mockRestore();
      view.unmount();
    }
  });

  it("announces each failure when the opener throws twice in a row", async () => {
    const open = vi.spyOn(Linking, "openURL").mockImplementation(() => {
      throw new Error("blocked");
    });
    const view = renderWithTheme(<LocalServicesScreen {...props} />);
    try {
      const region = live(view.container)!;
      await press(view.container);
      const first = region.firstElementChild;
      expect(first?.textContent).toContain("callFailed");
      await press(view.container);
      // Clearing and failing in one press is one render: the same words in
      // the same node change nothing for a screen reader to announce.
      expect(region.firstElementChild?.textContent).toBe(first!.textContent);
      expect(region.firstElementChild).not.toBe(first);
    } finally {
      open.mockRestore();
      view.unmount();
    }
  });

  it("keeps the idle live region free of text, which would hold a blank line", async () => {
    const open = vi
      .spyOn(Linking, "openURL")
      .mockRejectedValueOnce(new Error("blocked"));
    const view = renderWithTheme(<LocalServicesScreen {...props} />);
    try {
      const region = live(view.container)!;
      // The region is a box with nothing in it; the message is its child.
      expect(region.childNodes).toHaveLength(0);
      await press(view.container);
      expect(region.childElementCount).toBe(1);
    } finally {
      open.mockRestore();
      view.unmount();
    }
  });

  it("closes the gap while the failure live region is empty", async () => {
    const open = vi
      .spyOn(Linking, "openURL")
      .mockRejectedValueOnce(new Error("blocked"));
    const view = renderWithTheme(<LocalServicesScreen {...props} />);
    try {
      const region = live(view.container);
      expect(region).not.toBeNull();
      // The region stays mounted while empty (the test above), so its group
      // must not space it from the provenance line until it has words.
      const gap = () =>
        parseFloat(getComputedStyle(region!.parentElement!).gap);
      expect(gap()).toBe(0);
      await press(view.container);
      expect(gap()).toBeGreaterThan(0);
    } finally {
      open.mockRestore();
      view.unmount();
    }
  });

  const joiners: [string, () => unknown][] = [
    [
      "throws",
      () => {
        throw new Error("blocked");
      },
    ],
    ["rejects", () => Promise.reject(new Error("blocked"))],
  ];
  it.each(joiners)("keeps Join quiet when the opener %s", async (_, open) => {
    const onCall = vi.fn(open);
    // What a visitor's browser reports as an uncaught error. A throw that
    // leaves a DOM listener lands here in happy-dom, as it does on a page.
    const uncaught: unknown[] = [];
    const onUncaught = (event: ErrorEvent) => uncaught.push(event.error);
    window.addEventListener("error", onUncaught);
    const view = renderWithTheme(
      <LocalServicesScreen
        {...props}
        joinHref="mailto:guide@example.invalid"
        onCall={onCall}
      />,
    );
    try {
      await act(async () => {
        view.container
          .querySelector<HTMLElement>('[data-testid="local-services-join"]')!
          .click();
        // The opener runs inside the press, not after it: a link opened
        // outside the user gesture can be blocked.
        expect(onCall).toHaveBeenCalledExactlyOnceWith(
          "mailto:guide@example.invalid",
        );
      });
      // Before the fix the throw left the press handler.
      expect(uncaught).toEqual([]);
      // Join reports nothing: only the call and the chat do.
      expect(alert(view.container)).toBeNull();
    } finally {
      window.removeEventListener("error", onUncaught);
      view.unmount();
    }
  });

  it("drops a synchronous failure when the phone changes", async () => {
    const view = renderWithTheme(
      <LocalServicesScreen
        {...props}
        onCall={() => {
          throw new Error("blocked");
        }}
      />,
    );
    try {
      await press(view.container);
      expect(alert(view.container)?.textContent).toContain("callFailed");
      view.rerender(
        <LocalServicesScreen
          {...props}
          services={[
            { ...driver, contact: { phone: "(00) 0000-0009", email: null } },
          ]}
        />,
      );
      expect(alert(view.container)).toBeNull();
    } finally {
      view.unmount();
    }
  });

  it.each(["successful WhatsApp press", "phone change"])(
    "ignores a late call rejection after a %s",
    async (change) => {
      let reject!: () => void;
      const pending = new Promise<void>((_, fail) => {
        reject = () => fail(new Error("late"));
      });
      const open = vi.fn().mockReturnValueOnce(pending).mockResolvedValue(true);
      const view = renderWithTheme(
        <LocalServicesScreen {...props} onCall={open} />,
      );
      try {
        await press(view.container);
        if (change === "phone change") {
          view.rerender(
            <LocalServicesScreen
              {...props}
              services={[
                {
                  ...driver,
                  contact: { phone: "(00) 0000-0009", email: null },
                },
              ]}
            />,
          );
        } else {
          await press(view.container, "whatsapp");
          expect(open).toHaveBeenCalledTimes(2);
        }
        await act(async () => reject());
        expect(alert(view.container)).toBeNull();
      } finally {
        view.unmount();
      }
    },
  );
});

describe("the directory story", () => {
  // Its picture is a visual baseline: an unfilled text would be approved as is.
  it("fills in the hours, the area and the price", () => {
    const { container } = renderWithTheme(Directory.render());

    const text = container.textContent ?? "";
    expect(text).toContain("Every day, 06:00 to 20:00");
    expect(text).toContain("Goes to: Ilha toda");
    expect(text).toMatch(/From R\$\s?10\b/);
    expect(text).not.toContain("{{");
    expect(text).not.toContain("undefined");
  });
});
