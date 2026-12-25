// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Destination } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";

import { createT, LOCALES } from "@/i18n";
import { LocaleProvider } from "@/i18n/provider";

const contact = { name: "Associação de exemplo", email: "guia@example.org" };
const seam = vi.hoisted(() => ({
  destination: undefined as unknown,
  locale: "en",
}));
vi.mock("@/data/destination", () => ({
  getJourneyDataset: () => ({
    ok: true,
    value: { destination: seam.destination, categories: [], places: [] },
  }),
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("expo-router", () => ({
  Link: ({ href, children }: { href: string; children?: ReactNode }) =>
    createElement("a", { href }, children),
  useLocalSearchParams: () => ({ locale: seam.locale }),
}));

const { default: Privacy } = await import("@/app/[locale]/privacy");
const { SiteLinks } = await import("./site-links");

const fixture: Destination = loadFixture("cotijuba", "destination");
const links = (container: HTMLElement) =>
  [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));

beforeEach(() => {
  seam.locale = "en";
  seam.destination = { ...fixture, contact };
});

describe("privacy page", () => {
  it.each(LOCALES)("says it all in %s, with nothing left to fill in", (l) => {
    seam.locale = l;
    const { container } = renderWithTheme(<Privacy />);
    const t = createT(l);
    expect(container.querySelector("h1")?.textContent).toBe(t("privacy.title"));
    expect(container.querySelectorAll("h2")).toHaveLength(8);
    for (const word of [
      contact.name,
      contact.email,
      "Cloudflare",
      "OpenFreeMap",
    ])
      expect(container.textContent).toContain(word);
    expect(container.textContent).not.toMatch(/\{\{|privacy\./);
    expect(links(container)).toContain("mailto:guia@example.org");
  });

  it("promises no contact when the content names none", () => {
    seam.destination = fixture;
    const { container } = renderWithTheme(<Privacy />);
    expect(container.querySelectorAll("h2")).toHaveLength(4);
    expect(links(container).join()).not.toContain("mailto:");
  });
});

describe("SiteLinks", () => {
  const show = (name?: string, to?: typeof contact) =>
    links(
      renderWithTheme(
        <LocaleProvider locale="en">
          <SiteLinks locale="en" placeName={name} contact={to} />
        </LocaleProvider>,
      ).container,
    );

  it("leads to the privacy page, and on a place to a report that names it", () => {
    expect(show()).toEqual(["/en/privacy"]);
    expect(show("Praia & mar", contact)).toEqual([
      "mailto:guia@example.org?subject=Correction%3A%20Praia%20%26%20mar",
      "/en/privacy",
    ]);
  });

  it("offers no report when the content names no contact", () => {
    seam.destination = fixture;
    expect(show("Praia")).toEqual(["/en/privacy"]);
  });
});
