import { loadDestination } from "@guia-la/fixtures";
import type { Category, Destination, Place } from "@guia-la/core";

/**
 * Typed fixture access for tests.
 *
 * Failure class served: a test that imports raw JSON or treats a malformed
 * fixture set as an empty one, so it asserts on `[]`/`undefined` and stays
 * green while the real fixture contract is broken. `loadFixture` goes
 * through the validated `@guia-la/fixtures` loader and throws with the
 * loader's message; an unknown destination or kind is an error, never an
 * empty result.
 */

export type FixtureKind = "destination" | "categories" | "places";

export function loadFixture(
  destination: string,
  kind: "destination",
): Destination;
export function loadFixture(
  destination: string,
  kind: "categories",
): Category[];
export function loadFixture(destination: string, kind: "places"): Place[];
export function loadFixture(
  destination: string,
  kind: FixtureKind,
): Destination | Category[] | Place[];
export function loadFixture(
  destination: string,
  kind: FixtureKind,
): Destination | Category[] | Place[] {
  const result = loadDestination(destination);
  if (!result.ok) {
    throw new Error(`loadFixture: ${result.error.message}`);
  }
  switch (kind) {
    case "destination":
      return result.value.destination;
    case "categories":
      return result.value.categories;
    case "places":
      return result.value.places;
    default:
      throw new Error(
        `loadFixture: unknown fixture kind "${String(kind)}" (available: destination, categories, places)`,
      );
  }
}
