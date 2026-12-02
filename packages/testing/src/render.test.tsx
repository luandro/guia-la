// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

import { createElement, useEffect } from "react";

import { Text, cotijubaPreset, serraPreset, useTheme } from "@guia-la/ui";
import type { ThemeContextValue } from "@guia-la/ui";

import { renderWithTheme } from "./render";

/**
 * Records the roots `renderWithTheme` creates. React's own failed-render
 * unwinding leaves a supplied container empty either way, so the DOM alone
 * cannot prove that the failure path called `root.unmount()`; this wrapper can,
 * and removing that call fails the suite.
 */
const roots = vi.hoisted(() => ({
  created: [] as Array<{ unmounted: boolean }>,
}));

vi.mock("react-dom/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-dom/client")>();
  return {
    ...actual,
    createRoot: (...args: Parameters<typeof actual.createRoot>) => {
      const root = actual.createRoot(...args);
      const record = { unmounted: false };
      roots.created.push(record);
      return {
        render: (children: Parameters<typeof root.render>[0]) =>
          root.render(children),
        unmount: () => {
          record.unmounted = true;
          root.unmount();
        },
      };
    },
  };
});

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

  it("defaults to the light mode", () => {
    const { read, element } = probe();
    const handle = renderWithTheme(element);
    try {
      expect(read().mode).toBe("light");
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

  it("removes the auto container even when an effect cleanup throws on unmount", () => {
    // Failure class served: an owned container leaking into document.body when
    // a cleanup error escapes root.unmount(). The error must still reach the
    // caller, so the container removal has to run in a finally, not only on the
    // success path.
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    function CleanupExplodes() {
      useEffect(
        () => () => {
          throw new Error("cleanup exploded");
        },
        [],
      );
      return null;
    }
    const handle = renderWithTheme(createElement(CleanupExplodes));
    const { container } = handle;
    try {
      expect(container.isConnected).toBe(true);
      expect(() => handle.unmount()).toThrow("cleanup exploded");
      expect(container.isConnected).toBe(false);
    } finally {
      consoleError.mockRestore();
      container.remove();
    }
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
    roots.created.length = 0;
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
    expect(roots.created).toHaveLength(1);
    expect(roots.created[0]?.unmounted).toBe(true);
    container.remove();
  });
});
