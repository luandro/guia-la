import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  WidgetManifest,
  capabilityMapping,
  defineWidget,
  validateNativeDeps,
} from "./index.js";

const manifest = {
  id: "places",
  version: "1.0.0",
  capabilities: ["location", "maps", "offlineMaps"],
  nativeDeps: ["expo-location"],
  configSchema: z.object({}),
  routes: [{ pattern: "/widgets/places", titleKey: "widgets.places.title" }],
  cards: [{ titleKey: "widgets.places.title", route: "/widgets/places" }],
  stringKeys: ["widgets.places.title"],
  stories: ["places.stories.tsx"],
} satisfies WidgetManifest;

describe("WidgetManifest", () => {
  it("accepts a complete manifest with all v1 capabilities", () => {
    expect(WidgetManifest.safeParse(manifest).success).toBe(true);
  });

  it.each([
    ["id", { id: "Bad_Id" }],
    ["id", { id: "unknown-widget" }],
    ["capabilities", { capabilities: ["camera"] }],
    ["routes", { routes: undefined }],
    ["configSchema", { configSchema: { parse: () => ({}) } }],
    ["analyticsEvents", { analyticsEvents: ["view"] }],
  ])("rejects invalid %s and names the field", (field, changes) => {
    const result = WidgetManifest.safeParse({ ...manifest, ...changes });
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues.some((issue) => issue.path[0] === field)).toBe(
        true,
      );
  });

  it.each([
    "id",
    "version",
    "capabilities",
    "nativeDeps",
    "configSchema",
    "routes",
    "cards",
    "stringKeys",
    "stories",
  ])("requires %s", (field) => {
    const input = { ...manifest } as Record<string, unknown>;
    delete input[field];
    const result = WidgetManifest.safeParse(input);
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues.some((issue) => issue.path[0] === field)).toBe(
        true,
      );
  });

  it("accepts an explicitly empty analyticsEvents array", () => {
    expect(
      WidgetManifest.safeParse({ ...manifest, analyticsEvents: [] }).success,
    ).toBe(true);
  });

  it("owns a mapping for exactly the v1 capabilities", () => {
    expect(Object.keys(capabilityMapping).sort()).toEqual(
      ["location", "maps", "offlineMaps"].sort(),
    );
    for (const entry of Object.values(capabilityMapping)) {
      expect(Array.isArray(entry.permissions)).toBe(true);
      expect(Array.isArray(entry.plugins)).toBe(true);
    }
  });

  it("validates native dependencies against the package dependencies", () => {
    const valid = manifest;
    expect(() =>
      validateNativeDeps(valid, { "expo-location": "^1.0.0" }),
    ).not.toThrow();
    expect(() => validateNativeDeps(valid, {})).toThrow(/expo-location/);
  });

  it("returns a valid widget definition", () => {
    const valid = manifest;
    expect(defineWidget(valid).id).toBe("places");
  });
});
