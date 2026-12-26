// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

import type { Locale, PlacePhoto } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";

import { LocaleProvider } from "@/i18n/provider";

vi.mock("expo-router", () => ({
  Link: ({ href, children }: { href: string; children?: ReactNode }) =>
    createElement("a", { href }, children),
}));

const { PlaceCover, PlacePhotos } = await import("./place-photos");
const [fixture] = loadFixture("cotijuba", "places");

const photo: PlacePhoto = {
  file: "praia.jpg",
  width: 1600,
  height: 1200,
  alt: { "pt-BR": "Areia clara e árvores", en: "Pale sand and trees" },
  credit: "Nome de Exemplo",
  license: "Used with permission",
  checkedAt: "2026-12-20",
};

const show = async (node: ReactNode, locale: Locale = "en") =>
  (
    await renderWithTheme(
      <LocaleProvider locale={locale}>{node}</LocaleProvider>,
    )
  ).container;

const photos = (list: PlacePhoto[], locale?: Locale) =>
  show(
    <PlacePhotos place={{ ...fixture, photos: list }} defaultLocale="pt-BR" />,
    locale,
  );

describe("PlacePhotos", () => {
  it("shows each photo with its description and its author", async () => {
    const container = await photos([photo, { ...photo, file: "trilha.jpg" }]);
    const images = [...container.querySelectorAll("img")];
    expect(images.map((image) => image.getAttribute("src"))).toEqual([
      "/photos/praia.jpg",
      "/photos/trilha.jpg",
    ]);
    expect(images[0].getAttribute("alt")).toBe("Pale sand and trees");
    expect(container.textContent).toContain(
      "Photo: Nome de Exemplo (Used with permission)",
    );
    expect(container.querySelector("a")).toBeNull();
  });

  it("describes it in the guide's own language when there is no other", async () => {
    const container = await photos([photo], "de");
    expect(container.querySelector("img")?.getAttribute("alt")).toBe(
      "Areia clara e árvores",
    );
  });

  it("links to where the photo comes from, when it has a page", async () => {
    const sourceUrl = "https://example.org/praia";
    const container = await photos([{ ...photo, sourceUrl }]);
    const link = container.querySelector("a");
    expect(link?.getAttribute("href")).toBe(sourceUrl);
    expect(link?.textContent).toContain("Nome de Exemplo");
  });

  it("leaves no gap for a place without photos", async () => {
    expect((await photos([])).querySelector("img")).toBeNull();
    const none = await show(
      <PlacePhotos place={fixture} defaultLocale="pt-BR" />,
    );
    expect(none.textContent).toBe("");
  });
});

describe("PlaceCover", () => {
  it("is the first photo, silent beside the name it belongs to", async () => {
    const container = await show(
      <PlaceCover
        place={{ ...fixture, photos: [photo, { ...photo, file: "b.jpg" }] }}
      />,
    );
    const images = container.querySelectorAll("img");
    expect(images).toHaveLength(1);
    expect(images[0].getAttribute("src")).toBe("/photos/praia.jpg");
    expect(images[0].getAttribute("alt")).toBe("");
    // A list of photos must not all load at once on a slow connection.
    expect(images[0].getAttribute("loading")).toBe("lazy");
  });
});
