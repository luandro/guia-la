// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { renderWithTheme } from "@guia-la/testing/render";

import { createT } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";

import { EmptyView, ErrorView, LoadingView, OfflineHint } from "./journey-ui";

/**
 * State-matrix component suite (Phase 05, PR 05-2).
 *
 * Failure class served: the journey states rendered without their real
 * provider stack. The earlier `journey-ui.test.ts` asserts static markup with
 * `t(key) -> key`, so it stays green even if a state stops announcing itself,
 * loses its retry control, or renders the wrong copy. These tests render the
 * real primitives through react-native-web, under the real ThemeProvider
 * (`renderWithTheme`) and the real catalogs, and assert what a user sees:
 * roles, accessible names, the page's single h1, and the retry control's
 * effect. Every expected string comes from the catalog by key (D-14), never a
 * hardcoded literal.
 */

const t = createT("en");

function renderState(node: ReactNode) {
  return renderWithTheme(<LocaleProvider locale="en">{node}</LocaleProvider>);
}

function byRole(container: HTMLElement, role: string): Element | null {
  return container.querySelector(`[role="${role}"]`);
}

function headings(container: HTMLElement): Element[] {
  return [...container.querySelectorAll("h1")];
}

describe("journey state matrix", () => {
  it("announces loading as a labelled progressbar, never as silent blocks", () => {
    const handle = renderState(<LoadingView />);
    try {
      const progressbar = byRole(handle.container, "progressbar");
      expect(progressbar).not.toBeNull();
      expect(progressbar?.getAttribute("aria-label")).toBe(t("places.loading"));
      // The skeletons themselves stay out of the accessibility tree; the one
      // accessible name carries the state.
      expect(
        handle.container.querySelectorAll('[role="progressbar"]'),
      ).toHaveLength(1);
    } finally {
      handle.unmount();
    }
  });

  it("renders empty as the page's one h1 plus the explanation", () => {
    const handle = renderState(<EmptyView />);
    try {
      const h1s = headings(handle.container);
      expect(h1s).toHaveLength(1);
      expect(h1s[0]?.textContent).toBe(t("places.empty"));
      expect(handle.container.textContent).toContain(t("places.emptyDetail"));
      expect(byRole(handle.container, "button")).toBeNull();
    } finally {
      handle.unmount();
    }
  });

  it("renders a timeout error naming the wait and offering retry", () => {
    const retry = vi.fn();
    const handle = renderState(
      <ErrorView error={{ kind: "timeout" }} retry={retry} />,
    );
    try {
      expect(byRole(handle.container, "alert")).not.toBeNull();
      const h1s = headings(handle.container);
      expect(h1s).toHaveLength(1);
      expect(h1s[0]?.textContent).toBe(t("places.errorTitle"));
      expect(handle.container.textContent).toContain(t("places.timeout"));
      expect(handle.container.textContent).not.toContain(
        t("places.errorDetail"),
      );

      const button = byRole(handle.container, "button");
      expect(button?.getAttribute("aria-label")).toBe(t("common.retry"));

      act(() => {
        (button as HTMLElement).click();
      });
      expect(retry).toHaveBeenCalledTimes(1);
    } finally {
      handle.unmount();
    }
  });

  it("renders a load error with the generic detail and the same retry control", () => {
    const handle = renderState(
      <ErrorView
        error={{ kind: "load", message: "failed to fetch" }}
        retry={() => {}}
      />,
    );
    try {
      expect(byRole(handle.container, "alert")).not.toBeNull();
      expect(headings(handle.container)).toHaveLength(1);
      expect(handle.container.textContent).toContain(t("places.errorDetail"));
      expect(handle.container.textContent).not.toContain(t("places.timeout"));
      expect(
        byRole(handle.container, "button")?.getAttribute("aria-label"),
      ).toBe(t("common.retry"));
    } finally {
      handle.unmount();
    }
  });

  it("shows the offline hint in a live status region without gating content", () => {
    const handle = renderState(
      <>
        <OfflineHint visible />
        <EmptyView />
      </>,
    );
    try {
      const status = byRole(handle.container, "status");
      expect(status).not.toBeNull();
      expect(status?.textContent).toBe(t("common.offlineHint"));
      // The hint annotates the screen; the empty state still renders under it.
      expect(headings(handle.container)).toHaveLength(1);
    } finally {
      handle.unmount();
    }
  });

  it("keeps the status region mounted but empty while online", () => {
    const handle = renderState(<OfflineHint visible={false} />);
    try {
      const status = byRole(handle.container, "status");
      expect(status).not.toBeNull();
      expect(status?.textContent).toBe("");
    } finally {
      handle.unmount();
    }
  });
});
