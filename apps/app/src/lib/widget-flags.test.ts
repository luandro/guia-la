import { describe, expect, it, vi } from "vitest";

import {
  fixtureFlagProvider,
  type WidgetFlagProvider,
} from "../data/flag-fixture";
import { applyWidgetFlags } from "./widget-flags";

// Module entries and key order mirror the registry emitted for serra-web.
const serraRegistry = {
  guides: { manifest: { id: "guides" } },
  places: { manifest: { id: "places" } },
  trails: { manifest: { id: "trails" } },
};

describe("applyWidgetFlags", () => {
  it("hides an included widget when its flag is false", () => {
    const result = applyWidgetFlags(serraRegistry, { places: false });

    expect(result).toEqual({
      guides: serraRegistry.guides,
      trails: serraRegistry.trails,
    });
  });

  it("reorders included widgets", () => {
    const result = applyWidgetFlags(serraRegistry, { trails: true }, [
      "trails",
      "guides",
      "places",
    ]);

    expect(Object.keys(result)).toEqual(["trails", "guides", "places"]);
    expect(result).toEqual(serraRegistry);
  });

  it("logs excluded tides once and preserves the Serra registry", async () => {
    const provider: WidgetFlagProvider = {
      getFlags: vi.fn().mockResolvedValue({ tides: true }),
    };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const flags = await provider.getFlags("serra");
      const result = applyWidgetFlags(serraRegistry, flags);

      expect(result).toEqual(serraRegistry);
      expect(Object.keys(result)).toEqual(Object.keys(serraRegistry));
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls.flat().join(" ")).toContain("tides");
    } finally {
      warn.mockRestore();
    }
  });

  it("ignores an unrecognized widget id without throwing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(() =>
        applyWidgetFlags(serraRegistry, { "unknown-widget": false }),
      ).not.toThrow();
      expect(warn.mock.calls.flat().join(" ")).toContain("unknown-widget");
    } finally {
      warn.mockRestore();
    }
  });
});

describe("fixtureFlagProvider", () => {
  it("serves the hostile boolean flag for Serra only", async () => {
    await expect(fixtureFlagProvider.getFlags("serra")).resolves.toEqual({
      tides: true,
    });
    await expect(
      fixtureFlagProvider.getFlags("cotijuba"),
    ).resolves.not.toHaveProperty("tides", true);
  });
});
