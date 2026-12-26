// @vitest-environment happy-dom
import { act, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { renderWithTheme } from "@guia-la/testing/render";

/**
 * Start screen widget navigation on native (M3b): the flagship registry holds
 * every destination's widgets together, so the native start screen must still
 * offer only its own destination's widgets. Failure class served: a Cotijuba
 * visitor on Android or iPhone sees Serra's trails and guides links with no
 * app screen behind them.
 */

const harness = vi.hoisted(() => ({
  flags: {} as Record<string, boolean>,
  getFlags: vi.fn(),
}));

// The build's config as Expo publishes it, as api.test.ts stands it in.
vi.mock("expo-constants", () => ({
  default: {
    expoConfig: {
      extra: {
        appEnv: "development",
        appVariant: "flagship",
        destinationId: "cotijuba",
      },
    },
  },
}));

vi.mock("@/data/flag-fixture", () => ({
  fixtureFlagProvider: {
    getFlags: (...args: unknown[]) => harness.getFlags(...args),
  },
}));

vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

// The ids the flagship profile composes, whatever profile was composed last.
// Navigation reads only the id and the manifest routes of a widget.
vi.mock("@/generated/registry", () => ({
  registry: Object.fromEntries(
    ["guides", "local-services", "places", "tides", "trails", "transport"].map(
      (id) => [id, { manifest: { routes: [] } }],
    ),
  ),
}));

// Real Link renders an anchor through the Pressable child on web; keep that
// shape (href on the child) without loading expo-router's navigator.
vi.mock("expo-router", async () => {
  const react = await import("react");
  return {
    Link: ({
      href,
      asChild,
      children,
    }: {
      href?: unknown;
      asChild?: boolean;
      children?: ReactNode;
    }) =>
      asChild && react.isValidElement(children)
        ? react.cloneElement(
            children as ReactElement<Record<string, unknown>>,
            { href: typeof href === "string" ? href : undefined },
          )
        : react.createElement(
            "a",
            { href: typeof href === "string" ? href : undefined },
            children,
          ),
  };
});

const { default: LocaleIndex } = await import("@/app/index");
const { Platform } = await import("react-native");

async function settle(): Promise<void> {
  for (let tick = 0; tick < 5; tick += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function renderStart() {
  const handle = renderWithTheme(<LocaleIndex />);
  await settle();
  return handle;
}

function widgetLinks(container: HTMLElement): Element[] {
  return [...container.querySelectorAll('a[href^="/en/widgets/"]')];
}

beforeEach(() => {
  harness.flags = {};
  harness.getFlags.mockReset();
  harness.getFlags.mockImplementation(async () => harness.flags);
});

describe("start screen widget navigation on native", () => {
  it("links only the destination's own widgets from the flagship registry", async () => {
    const originalOS = Platform.OS;
    (Platform as { OS: string }).OS = "android";
    try {
      const handle = await renderStart();
      try {
        const links = widgetLinks(handle.container);
        expect(links.map((link) => link.getAttribute("href"))).toEqual([
          "/en/widgets/local-services",
          "/en/widgets/places",
          "/en/widgets/tides",
          "/en/widgets/transport",
        ]);
      } finally {
        handle.unmount();
      }
    } finally {
      (Platform as { OS: string }).OS = originalOS;
    }
  });
});
