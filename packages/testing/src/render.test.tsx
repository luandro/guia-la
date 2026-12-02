// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

import { createElement } from "react";

import { Text, cotijubaPreset, serraPreset, useTheme } from "@guia-la/ui";
import type { ThemeContextValue } from "@guia-la/ui";

import { renderWithTheme } from "./render";

function probe(): {
  read: () => ThemeContextValue;
  element: ReturnType<typeof createElement>;
} {
  let seen: ThemeContextValue | undefined;
  function Probe() {
    seen = useTheme();
    return createElement(Text, null, "PROBE");
  }
  return {
    read: () => {
      if (!seen) throw new Error("Probe did not render");
      return seen;
    },
    element: createElement(Probe),
  };
}

describe("renderWithTheme", () => {
  it("renders into a live document container the caller can inspect", () => {
    const handle = renderWithTheme(createElement("div", null, "VISIBLE"));
    try {
      expect(handle.container.isConnected).toBe(true);
      expect(handle.container.textContent).toBe("VISIBLE");
    } finally {
      handle.unmount();
    }
  });

  it("wraps the tree in the real ThemeProvider with the requested preset", () => {
    const { read, element } = probe();
    const handle = renderWithTheme(element, {
      presetId: cotijubaPreset.id,
      mode: "light",
    });
    try {
      const theme = read();
      expect(theme.presetId).toBe(cotijubaPreset.id);
      expect(theme.mode).toBe("light");
      expect(theme.tokens.colors.background).toBe(
        cotijubaPreset.colors.light.background,
      );
    } finally {
      handle.unmount();
    }
  });

  it("honours a non-default preset and mode", () => {
    const { read, element } = probe();
    const handle = renderWithTheme(element, {
      presetId: serraPreset.id,
      mode: "dark",
    });
    try {
      const theme = read();
      expect(theme.presetId).toBe(serraPreset.id);
      expect(theme.mode).toBe("dark");
      expect(theme.tokens.colors.background).toBe(
        serraPreset.colors.dark.background,
      );
    } finally {
      handle.unmount();
    }
  });

  it("rerenders inside the same provider and unmounts cleanly", () => {
    const handle = renderWithTheme(createElement("div", null, "FIRST"));
    expect(handle.container.textContent).toBe("FIRST");
    expect(document.body.contains(handle.container)).toBe(true);

    handle.rerender(createElement("div", null, "SECOND"));
    expect(handle.container.textContent).toBe("SECOND");

    handle.unmount();
    expect(document.body.contains(handle.container)).toBe(false);
  });

  it("uses a caller-supplied container without removing it on unmount", () => {
    const container = document.createElement("section");
    document.body.appendChild(container);
    const handle = renderWithTheme(createElement("div", null, "HOSTED"), {
      container,
    });
    try {
      expect(handle.container).toBe(container);
      expect(container.textContent).toBe("HOSTED");
    } finally {
      handle.unmount();
    }
    expect(document.body.contains(container)).toBe(true);
    container.remove();
  });

  it("removes the auto container and root when the initial render throws", () => {
    const before = document.body.childElementCount;
    function Explodes(): never {
      throw new Error("render exploded");
    }
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      expect(() => renderWithTheme(createElement(Explodes))).toThrow(
        "render exploded",
      );
    } finally {
      consoleError.mockRestore();
    }
    expect(document.body.childElementCount).toBe(before);
  });

  it("keeps a caller-supplied container but unmounts its root on failure", () => {
    const container = document.createElement("section");
    document.body.appendChild(container);
    function Explodes(): never {
      throw new Error("render exploded");
    }
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    try {
      expect(() =>
        renderWithTheme(createElement(Explodes), { container }),
      ).toThrow("render exploded");
    } finally {
      consoleError.mockRestore();
    }
    expect(document.body.contains(container)).toBe(true);
    expect(container.childElementCount).toBe(0);
    container.remove();
  });
});
