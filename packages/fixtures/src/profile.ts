import type {
  BoatSchedule,
  DestinationData,
  DestinationFixtureFiles,
  DestinationKey,
  DestinationRegistryEntry,
  Result,
  TideSeries,
} from "@guia-la/core";

export interface ProfileFixtureFiles extends DestinationFixtureFiles {
  boats?: unknown;
  tides?: unknown;
}

export interface FixtureProfile {
  readonly destinationId: DestinationKey;
  readonly fixtureFiles: ProfileFixtureFiles;
  loadDestination(id: string): Result<DestinationData>;
  loadBoats(id: string): Result<BoatSchedule[]>;
  loadTides(id: string): Result<TideSeries[]>;
}

/**
 * Bind one statically imported dataset to its registry entry. This module has
 * no concrete JSON imports; only profiles/<id>.ts supplies fixture files.
 */
export function createFixtureProfile(
  definition: DestinationRegistryEntry,
  fixtureFiles: ProfileFixtureFiles,
): FixtureProfile {
  const destinationId = definition.id;
  return {
    destinationId,
    fixtureFiles,
    loadDestination(id) {
      if (id !== destinationId) {
        return unavailable(id, "destination", [destinationId]);
      }
      return definition.fixtureLoader.loadDestination(fixtureFiles);
    },
    loadBoats(id) {
      if (id !== destinationId || fixtureFiles.boats === undefined) {
        const available =
          fixtureFiles.boats === undefined ? [] : [destinationId];
        return unavailable(id, "boats", available);
      }
      return definition.fixtureLoader.loadBoats(fixtureFiles.boats);
    },
    loadTides(id) {
      if (id !== destinationId || fixtureFiles.tides === undefined) {
        const available =
          fixtureFiles.tides === undefined ? [] : [destinationId];
        return unavailable(id, "tides", available);
      }
      return definition.fixtureLoader.loadTides(fixtureFiles.tides);
    },
  };
}

export function unavailable(
  id: string,
  kind: string,
  available: readonly string[],
): { ok: false; error: { message: string } } {
  const suffix = kind === "destination" ? "" : ` for ${kind}`;
  return {
    ok: false,
    error: {
      message: `unknown destination "${id}"${suffix} (available: ${available.join(", ")})`,
    },
  };
}
