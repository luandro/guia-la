// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";

import { LocaleProvider } from "@/i18n/provider";

vi.mock("expo-router", () => ({
  Link: ({ href, children }: { href: string; children?: ReactNode }) =>
    createElement("a", { href }, children),
}));

const { PlaceSource } = await import("./place-source");
const [fixture] = loadFixture("cotijuba", "places");

const show = async (place: typeof fixture) => {
  const { container } = await renderWithTheme(
    <LocaleProvider locale="en">
      <PlaceSource place={place} />
    </LocaleProvider>,
  );
  return container;
};

describe("PlaceSource", () => {
  it("names a checked place's source and terms, and links to it", async () => {
    const container = await show({
      ...fixture,
      source: "Residents' association",
      sourceUrl: "https://example.org/places",
      license: "CC BY 4.0",
    });
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe("https://example.org/places");
    expect(link?.textContent).toBe(
      "Source: Residents' association (CC BY 4.0)",
    );
  });

  it("shows nothing for a made-up place", async () => {
    expect((await show(fixture)).textContent).toBe("");
  });
});
