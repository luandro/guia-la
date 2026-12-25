// @vitest-environment happy-dom
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

import { renderWithTheme } from "@guia-la/testing/render";

import { BackToPlaces } from "./back-to-places";

/**
 * The way back from a widget's screen. Failure class served: a blank page.
 * expo-router's `Link asChild` copies the child's `style` with an object
 * spread (Radix Slot), so an array becomes the keys "0" and "1", and a
 * browser throws on them the first time the link renders on the client. The
 * static export hides it, because hydration sets no styles.
 */
const linked = vi.hoisted(() => ({ style: undefined as unknown }));

vi.mock("expo-router", () => ({
  Link: ({ children }: { children: ReactElement<{ style?: unknown }> }) => {
    linked.style = children.props.style;
    return children;
  },
}));

describe("BackToPlaces", () => {
  it("gives Link a child whose style is one object, never an array", () => {
    const handle = renderWithTheme(
      <BackToPlaces locale="en" t={(key) => key} />,
    );
    try {
      expect(linked.style).toBeTypeOf("object");
      expect(Array.isArray(linked.style)).toBe(false);
    } finally {
      handle.unmount();
    }
  });
});
