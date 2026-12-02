import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

import { ThemeProvider } from "@guia-la/ui";
import type { ModeSetting, ThemePreset } from "@guia-la/ui";

/**
 * Render a tree inside the real `ThemeProvider`.
 *
 * Failure class served: a component test that mocks the theme or renders
 * outside the provider, so it asserts on the context fallback instead of the
 * preset × mode the app actually ships. The provider is the real component
 * from `@guia-la/ui` (through react-native-web under Vitest), never a fake.
 *
 * Needs a DOM environment: put `// @vitest-environment happy-dom` at the top
 * of the test file. The handle owns an auto-appended container unless the
 * caller passes one.
 */

export type RenderWithThemeOptions = {
  /** Initial preset id; defaults to the provider's default preset. */
  presetId?: string;
  /** Initial mode setting; defaults to "light" for deterministic tokens. */
  mode?: ModeSetting;
  /** Preset registry; defaults to the shipped presets. */
  presets?: Readonly<Record<string, ThemePreset>>;
  /** Existing container to render into (not removed on unmount). */
  container?: HTMLElement;
};

export type RenderWithThemeResult = {
  container: HTMLElement;
  rerender: (ui: ReactNode) => void;
  unmount: () => void;
};

// React only wraps renders in act() when this flag is set; without it every
// rerender logs a warning and effects flush outside the test's control.
(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

export function renderWithTheme(
  ui: ReactNode,
  options: RenderWithThemeOptions = {},
): RenderWithThemeResult {
  if (typeof document === "undefined") {
    throw new Error(
      "renderWithTheme needs a DOM environment: add `// @vitest-environment happy-dom` to the test file",
    );
  }

  const { presetId, mode = "light", presets, container: provided } = options;
  const container = provided ?? document.createElement("div");
  if (!provided) {
    document.body.appendChild(container);
  }

  const root = createRoot(container);
  const tree = (node: ReactNode) =>
    createElement(ThemeProvider, {
      initialPresetId: presetId,
      initialModeSetting: mode,
      presets,
      children: node,
    });
  try {
    act(() => {
      root.render(tree(ui));
    });
  } catch (error) {
    // A failed initial render never returns a handle, so clean up here: unmount
    // the root (which can rethrow) and drop an auto-created container, leaving
    // the DOM as the caller found it before rethrowing the render error.
    try {
      act(() => {
        root.unmount();
      });
    } catch {
      // The render error is the one the caller needs to see.
    } finally {
      if (!provided) {
        container.remove();
      }
    }
    throw error;
  }

  return {
    container,
    rerender: (next: ReactNode) => {
      act(() => {
        root.render(tree(next));
      });
    },
    unmount: () => {
      try {
        act(() => {
          root.unmount();
        });
      } finally {
        // A cleanup error must still reach the caller, but an owned container
        // must never leak into document.body because of it.
        if (!provided) {
          container.remove();
        }
      }
    },
  };
}
