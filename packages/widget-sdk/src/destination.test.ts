import { describe, expect, it } from "vitest";

import { loadFixture } from "@guia-la/testing/fixtures";

import { defineDestination, validateDestination } from "./index.js";

const cotijubaFixture = loadFixture("cotijuba", "destination");
const serraFixture = loadFixture("serra", "destination");

// The 06-3 validator accepts source paths and fixture content as context.
// Keep the existing implementation untouched for the red pass.
const validate = validateDestination as (
  destination: { id: string; widgets: string[]; locales: string[] },
  widgets: Record<string, unknown>,
  context: {
    destinationFile: string;
    fixtureFile: string;
    fixture: { id: string; locales: string[] };
  },
) => void;

const destinationFile = "destinations/cotijuba/destination.ts";
const fixtureFile = "packages/fixtures/cotijuba/destination.json";
const destination = {
  id: "cotijuba",
  widgets: ["places"],
  locales: cotijubaFixture.locales,
};
const context = { destinationFile, fixtureFile, fixture: cotijubaFixture };
const places = { routes: [{ pattern: "/widgets/places" }], capabilities: [] };

describe("destination validation", () => {
  it("accepts known widget ids from a plain registry", () => {
    expect(() =>
      validateDestination(
        { id: "cotijuba", widgets: ["places"] },
        { places: {} },
      ),
    ).not.toThrow();
  });

  it("rejects an unknown widget id and names it", () => {
    expect(() =>
      validateDestination(
        { id: "cotijuba", widgets: ["missing-widget"] },
        { places: {} },
      ),
    ).toThrow(/missing-widget/);
  });

  it("defines a destination", () => {
    expect(defineDestination({ id: "cotijuba", widgets: ["places"] }).id).toBe(
      "cotijuba",
    );
  });

  it("names the destination file and unknown widget id", () => {
    expect(() =>
      validate({ ...destination, widgets: ["missing-widget"] }, {}, context),
    ).toThrow(/destinations\/cotijuba\/destination\.ts.*missing-widget/);
  });

  it("names the file and duplicate route pattern", () => {
    expect(() =>
      validate(
        { ...destination, widgets: ["places", "trails"] },
        { places, trails: { ...places } },
        context,
      ),
    ).toThrow(/destinations\/cotijuba\/destination\.ts.*\/widgets\/places/);
  });

  it("names the file and undeclared capability", () => {
    expect(() =>
      validate(
        destination,
        { places: { ...places, capabilities: ["camera"] } },
        context,
      ),
    ).toThrow(/destinations\/cotijuba\/destination\.ts.*camera/);
  });

  it.each([
    ["cotijuba", cotijubaFixture],
    ["serra", serraFixture],
  ])(
    "accepts %s when its slug and locales match its fixture",
    (slug, fixture) => {
      const paths = {
        destinationFile: `destinations/${slug}/destination.ts`,
        fixtureFile: `packages/fixtures/${slug}/destination.json`,
        fixture,
      };
      const valid = { id: slug, widgets: ["places"], locales: fixture.locales };
      expect(() => validate(valid, { places }, paths)).not.toThrow();
    },
  );

  it.each([
    ["cotijuba", cotijubaFixture],
    ["serra", serraFixture],
  ])("rejects %s slug mismatch naming both files", (slug, fixture) => {
    const paths = {
      destinationFile: `destinations/${slug}/destination.ts`,
      fixtureFile: `packages/fixtures/${slug}/destination.json`,
      fixture,
    };
    expect(() =>
      validate(
        { id: "wrong-slug", widgets: ["places"], locales: fixture.locales },
        { places },
        paths,
      ),
    ).toThrow(new RegExp(`${paths.destinationFile}.*${paths.fixtureFile}`));
  });

  it.each([
    ["cotijuba", cotijubaFixture],
    ["serra", serraFixture],
  ])("rejects %s locale mismatch naming both files", (slug, fixture) => {
    const paths = {
      destinationFile: `destinations/${slug}/destination.ts`,
      fixtureFile: `packages/fixtures/${slug}/destination.json`,
      fixture,
    };
    expect(() =>
      validate(
        { id: slug, widgets: ["places"], locales: ["pt-BR"] },
        { places },
        paths,
      ),
    ).toThrow(new RegExp(`${paths.destinationFile}.*${paths.fixtureFile}`));
  });
});
