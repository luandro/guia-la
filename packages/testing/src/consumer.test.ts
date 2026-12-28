// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Failure class served: the root entry point drifting back into a barrel that
 * eagerly loads every helper. A consumer that only needs `networkFail` would
 * then pull Vitest fake timers and the React DOM/UI render stack, which is
 * exactly what the subpath entry points exist to prevent. The mocks throw if
 * those modules are evaluated, and the package name (not a relative path) is
 * what a real consumer imports.
 */

const FORBIDDEN = [
  ["react-dom/client", "react-dom render stack"],
  ["@guia-la/ui", "@guia-la/ui render stack"],
  ["react-native", "react-native"],
  ["react-native-web", "react-native-web"],
  ["vitest", "vitest clock stack"],
] as const;

afterEach(() => {
  for (const [id] of FORBIDDEN) {
    vi.doUnmock(id);
  }
  vi.resetModules();
});

function forbid(id: string, label: string): void {
  vi.doMock(id, () => {
    throw new Error(`${label} was loaded by the root entry point`);
  });
}

describe("@guia-la/testing entry points", () => {
  it("imports the root without evaluating the render or clock stack", async () => {
    for (const [id, label] of FORBIDDEN) {
      forbid(id, label);
    }

    const root = await import("@guia-la/testing");

    expect(typeof root.networkFail).toBe("function");
    expect(typeof root.installNetworkFail).toBe("function");
    expect(typeof root.loadFixture).toBe("function");
    expect(typeof root.belemInstant).toBe("function");
    expect("renderWithTheme" in root).toBe(false);
    expect("withBelemClock" in root).toBe(false);
    expect("useBelemClock" in root).toBe(false);
  });

  it("imports each helper by its package subpath", async () => {
    const network = await import("@guia-la/testing/network");
    const fixtures = await import("@guia-la/testing/fixtures");
    const belem = await import("@guia-la/testing/belem");
    const clock = await import("@guia-la/testing/clock");
    const render = await import("@guia-la/testing/render");

    expect(typeof network.networkFail).toBe("function");
    expect(fixtures.loadFixture("cotijuba", "places")).toHaveLength(10);
    expect(belem.BELEM_TIME_ZONE).toBe("America/Belem");
    expect(typeof clock.withBelemClock).toBe("function");
    expect(typeof render.renderWithTheme).toBe("function");
  });
});
