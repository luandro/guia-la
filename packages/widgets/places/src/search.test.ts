// @vitest-environment happy-dom
import { filterPlaces } from "@guia-la/widgets-places";
import { describe, expect, it } from "vitest";

/**
 * Search and filter of the places (issue #194). Failure class served: a place
 * that a visitor names and doesn't find, or a list that changes order.
 */
const places = [
  { name: "Água Boa", summary: "Praia calma", category: "beach" },
  { name: "Casa do Cais", summary: "Quartos perto da agua", category: "stay" },
  { name: "Praia do Farol", summary: "Barracas e sombra", category: "beach" },
];
const names = (options: Parameters<typeof filterPlaces>[1]) =>
  filterPlaces(places, options).map(({ name }) => name);

describe("filterPlaces", () => {
  it.each(["", "   "])("keeps every place for the query %j", (query) => {
    expect(filterPlaces(places, { query })).toEqual(places);
  });

  it.each(["agua", "ÁGUA", " água "])(
    "finds %j whatever its accents",
    (query) => {
      expect(names({ query })).toEqual(["Água Boa", "Casa do Cais"]);
    },
  );

  it.each([
    ["d’agua", "Olho d'Água"],
    ["d'agua", "Olho d’Água"],
    ["d'agua", "Olho d‘Água"],
  ])("finds %j written with the other apostrophe", (query, name) => {
    const written = [{ name, summary: "Cachoeira", category: "nature" }];
    expect(filterPlaces(written, { query })).toEqual(written);
  });

  it("wants every word, in the name or the summary", () => {
    expect(names({ query: "praia sombra" })).toEqual(["Praia do Farol"]);
  });

  it("keeps one category, and searches inside it", () => {
    expect(names({ query: "", category: "beach" })).toEqual([
      "Água Boa",
      "Praia do Farol",
    ]);
    expect(names({ query: "agua", category: "stay" })).toEqual([
      "Casa do Cais",
    ]);
  });

  it("finds a place by the name of its kind", () => {
    const named = places.map((place) => ({
      ...place,
      kind: place.category === "stay" ? "Onde ficar" : "Praias",
    }));
    const found = filterPlaces(named, { query: "ficar" });
    expect(found.map(({ name }) => name)).toEqual(["Casa do Cais"]);
  });

  it("answers with nothing when nothing matches", () => {
    expect(filterPlaces(places, { query: "museu" })).toEqual([]);
  });

  it("leaves the list it was given alone", () => {
    const given = Object.freeze([...places]);
    filterPlaces(given, { query: "praia" });
    expect(given).toEqual(places);
  });
});
