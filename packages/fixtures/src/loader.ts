import {
  DESTINATION_IDS,
  type BoatSchedule,
  type DestinationData,
  type DestinationKey,
  type Result,
  type TideSeries,
} from "@guia-la/core";

import { unavailable, type FixtureProfile } from "./profile";
import * as cotijubaProfile from "./profiles/cotijuba";
import * as serraProfile from "./profiles/serra";

/** Compile-time exhaustive: adding a core id requires its concrete profile. */
export const PROFILE_BY_DESTINATION = {
  cotijuba: cotijubaProfile,
  serra: serraProfile,
} satisfies Record<DestinationKey, FixtureProfile>;

/**
 * All-fixtures API for tests and tools. Production app code must import
 * `@guia-la/fixtures/profile` instead, so this barrel and its sibling dataset
 * never enter a dedicated app bundle.
 */
const PROFILES = DESTINATION_IDS.map((id) => PROFILE_BY_DESTINATION[id]);
const AVAILABLE_DESTINATIONS = PROFILES.map((profile) => profile.destinationId);
const AVAILABLE_BOATS = PROFILES.filter(
  (profile) => profile.fixtureFiles.boats !== undefined,
).map((profile) => profile.destinationId);
const AVAILABLE_TIDES = PROFILES.filter(
  (profile) => profile.fixtureFiles.tides !== undefined,
).map((profile) => profile.destinationId);

export type { DestinationKey } from "@guia-la/core/identity";

/** Load and validate one destination from the all-fixtures test registry. */
export function loadDestination(id: string): Result<DestinationData> {
  const profile = profileFor(id);
  if (!profile) return unavailable(id, "destination", AVAILABLE_DESTINATIONS);
  return profile.loadDestination(id);
}

export function loadBoats(id: string): Result<BoatSchedule[]> {
  const profile = profileFor(id);
  if (!profile || profile.fixtureFiles.boats === undefined) {
    return unavailable(id, "boats", AVAILABLE_BOATS);
  }
  return profile.loadBoats(id);
}

export function loadTides(id: string): Result<TideSeries[]> {
  const profile = profileFor(id);
  if (!profile || profile.fixtureFiles.tides === undefined) {
    return unavailable(id, "tides", AVAILABLE_TIDES);
  }
  return profile.loadTides(id);
}

function profileFor(id: string): FixtureProfile | undefined {
  return PROFILES.find((profile) => profile.destinationId === id);
}
