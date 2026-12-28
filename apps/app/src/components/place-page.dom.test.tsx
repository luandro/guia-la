// @vitest-environment happy-dom
import { act, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UI_LOCALES } from "@guia-la/core";
import { loadFixture } from "@guia-la/testing/fixtures";
import { renderWithTheme } from "@guia-la/testing/render";

/**
 * A place's page (issues #222 to #224), whole. Failure classes served: a
 * button that opens another place, a page that ends without a way on, and
 * text missing in one of the six languages.
 */
const harness = vi.hoisted(() => ({
  params: { locale: "en", slug: "praia-da-ponta-norte" },
  openInMapsApp: vi.fn(),
}));

vi.mock("@/data/destination", () => ({
  getJourneyDataset: () => ({
    ok: true,
    value: {
      destination: loadFixture("cotijuba", "destination"),
      categories: loadFixture("cotijuba", "categories"),
      places: loadFixture("cotijuba", "places"),
    },
  }),
}));
vi.mock("@/generated/registry", () => ({
  registry: { places: { openInMapsApp: harness.openInMapsApp } },
}));
vi.mock("@/lib/net", () => ({
  isOnline: () => true,
  subscribeOnline: () => () => {},
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock("expo-image", async () => {
  const { createElement } = await import("react");
  return {
    Image: ({ alt }: { alt?: string }) => createElement("img", { alt }),
  };
});
vi.mock("expo-router", async () => {
  const react = await import("react");
  return {
    useLocalSearchParams: () => harness.params,
    Link: ({ href, children }: { href: string; children: ReactNode }) =>
      react.cloneElement(children as ReactElement<{ href?: string }>, { href }),
  };
});

const { default: PlaceDetail } = await import("@/app/[locale]/places/[slug]");

let handle: ReturnType<typeof renderWithTheme> | undefined;
async function show(params: Partial<typeof harness.params> = {}) {
  Object.assign(harness.params, params);
  handle = renderWithTheme(<PlaceDetail />);
  await act(async () => {});
  return handle.container;
}
const byId = (root: HTMLElement, id: string) =>
  root.querySelector<HTMLElement>(`[data-testid="${id}"]`);

beforeEach(() => {
  harness.params = { locale: "en", slug: "praia-da-ponta-norte" };
  harness.openInMapsApp.mockClear();
});
afterEach(() => {
  handle?.unmount();
  handle = undefined;
});

describe("place page", () => {
  it("has one title, its kind and its text", async () => {
    const page = await show();
    const titles = [...page.querySelectorAll("h1")];
    expect(titles.map((title) => title.textContent)).toEqual([
      "Ponta Norte Beach",
    ]);
    expect(page.textContent).toContain("Beach");
    expect(page.textContent).toContain("Quiet beach");
  });

  it("opens the map on this place, and the way there in the maps app", async () => {
    const page = await show();
    expect(byId(page, "see-on-map")?.getAttribute("href")).toBe(
      "/en/widgets/places?place=praia-da-ponta-norte",
    );
    expect(harness.openInMapsApp).not.toHaveBeenCalled();
    act(() => byId(page, "directions")!.click());
    expect(harness.openInMapsApp).toHaveBeenCalledWith({
      name: "Ponta Norte Beach",
      location: { lat: -1.238, lng: -48.562 },
    });
  });

  it("shows it on the drawn island, and nothing where that has no such spot", async () => {
    expect(byId(await show(), "place-on-map")).not.toBeNull();
    handle?.unmount();
    const outside = await show({ slug: "trilha-do-farol-velho" });
    expect(byId(outside, "place-on-map")).toBeNull();
  });

  it("goes on to the two nearest places", async () => {
    const links = [
      ...byId(await show(), "nearby")!.querySelectorAll("a[href]"),
    ].map((link) => link.getAttribute("href"));
    expect(links).toEqual([
      "/en/places/pousada-casa-do-cais",
      "/en/places/praia-das-garcas",
    ]);
  });

  it("leads back to the list", async () => {
    expect(byId(await show(), "page-back")?.getAttribute("href")).toBe(
      "/en/places",
    );
  });

  it.each(UI_LOCALES)("%s: every line is in the catalog", async (locale) => {
    const page = await show({ locale });
    expect(page.innerHTML).not.toMatch(
      /(?:places|home|common|offers)\.[a-z]|\{\{/i,
    );
  });

  it("shows sections in order: about, how to get there, what it offers, tips", async () => {
    const page = await show({ locale: "en", slug: "praia-da-ponta-norte" });
    const ids = [
      ...page.querySelectorAll(
        '[data-testid="section-about"], [data-testid="section-how-to-get-there"], [data-testid="section-offers"], [data-testid="section-tips"]',
      ),
    ].map((el) => el.getAttribute("data-testid"));
    expect(ids).toEqual([
      "section-about",
      "section-how-to-get-there",
      "section-offers",
      "section-tips",
    ]);
  });

  it("hides empty optional sections", async () => {
    const page = await show({ locale: "en", slug: "praia-do-vento-leste" });
    expect(byId(page, "section-about")).not.toBeNull();
    expect(byId(page, "section-how-to-get-there")).toBeNull();
    expect(byId(page, "section-offers")).toBeNull();
    expect(byId(page, "section-tips")).toBeNull();
  });

  it("marks missing translations on how to get there and tips", async () => {
    const page = await show({
      locale: "en",
      slug: "casa-de-cultura-do-porto",
    });
    const howTo = byId(page, "section-how-to-get-there")!;
    const tips = byId(page, "section-tips")!;
    expect(howTo.textContent).not.toContain("Showing original");
    expect(tips.textContent).toContain("Showing original");
    expect(tips.textContent).toContain("Português");
  });

  it("renders a kind badge with the place's kind label", async () => {
    const page = await show({
      locale: "en",
      slug: "posto-de-apoio-do-cais",
    });
    const badge = byId(page, "kind-badge-service");
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toContain("Useful service");
  });
});
