import { z } from "zod";

import {
  categorySchema,
  destinationSchema,
  placeSchema,
  type Category,
  type Destination,
  type DestinationData,
  type Place,
  type Result,
} from "./domain";
import type { DestinationDefinition } from "./identity";
import {
  boatScheduleFileSchema,
  tideSeriesFileSchema,
  type BoatSchedule,
  type TideSeries,
} from "./schedule";

export interface DestinationFixtureFiles {
  destination: unknown;
  categories: unknown;
  places: unknown;
}

/** Raw-data validators bound to one registry identity by createFixtureLoader. */
export interface DestinationFixtureLoader {
  loadDestination(dataset: DestinationFixtureFiles): Result<DestinationData>;
  loadBoats(raw: unknown): Result<BoatSchedule[]>;
  loadTides(raw: unknown): Result<TideSeries[]>;
}

/**
 * Bind raw fixture validation to a destination definition. Besides malformed
 * data, reject valid data belonging to another id or carrying stale registry
 * metadata instead of silently serving it under the wrong destination.
 */
export function createFixtureLoader(
  definition: DestinationDefinition,
): DestinationFixtureLoader {
  return {
    loadDestination(dataset) {
      const result = parseDestinationDataset(dataset);
      if (!result.ok) return result;
      const actual = result.value.destination;
      if (
        actual.id !== definition.id ||
        actual.name !== definition.name ||
        actual.defaultLocale !== definition.defaultLocale ||
        actual.timeZone !== definition.timeZone
      ) {
        return {
          ok: false,
          error: {
            message: `fixture identity mismatch for registry destination "${definition.id}" (${definition.name}/${definition.defaultLocale}/${definition.timeZone}): received "${actual.id}" (${actual.name}/${actual.defaultLocale}/${actual.timeZone})`,
          },
        };
      }
      return result;
    },
    loadBoats: parseBoatSchedules,
    loadTides: parseTideSeries,
  };
}

/** Validate one destination's three raw fixture files together. */
export function parseDestinationDataset(
  dataset: DestinationFixtureFiles,
): Result<DestinationData> {
  let destination: Destination;
  try {
    destination = destinationSchema.parse(dataset.destination);
  } catch (error) {
    const rawId = (dataset.destination as { id?: unknown } | null)?.id;
    const name =
      typeof rawId === "string" && rawId.length > 0 ? rawId : "unknown";
    return {
      ok: false,
      error: {
        message: `destination file invalid (id=${name}): ${zodMessage(error)}`,
      },
    };
  }

  let categories: Category[];
  try {
    categories = z.array(categorySchema).parse(dataset.categories);
  } catch (error) {
    return {
      ok: false,
      error: { message: `categories file invalid: ${zodMessage(error)}` },
    };
  }

  let places: Place[];
  try {
    places = z.array(placeSchema).parse(dataset.places);
  } catch (error) {
    return {
      ok: false,
      error: { message: `places file invalid: ${zodMessage(error)}` },
    };
  }

  const categoryIds = new Set(categories.map((category) => category.id));
  const ids = new Set<string>();
  const slugs = new Set<string>();
  const synthetic = destination.source === "synthetic";

  for (const place of places) {
    if ((place.source === "synthetic") !== synthetic) {
      return {
        ok: false,
        error: {
          message: `place ${place.id} (source "${place.source}") doesn't belong with destination source "${destination.source}": made-up and checked places never mix`,
        },
      };
    }
    if (!categoryIds.has(place.category)) {
      return {
        ok: false,
        error: {
          message: `place ${place.id} references category "${place.category}" missing from categories.json`,
        },
      };
    }
    if (ids.has(place.id)) {
      return {
        ok: false,
        error: {
          message: `duplicate place id "${place.id}" in destination ${destination.id}`,
        },
      };
    }
    ids.add(place.id);
    if (slugs.has(place.slug)) {
      return {
        ok: false,
        error: {
          message: `duplicate slug "${place.slug}" in destination ${destination.id}`,
        },
      };
    }
    slugs.add(place.slug);
    if (!place.content[destination.defaultLocale]) {
      return {
        ok: false,
        error: {
          message: `place ${place.id} has no content for the default locale ${destination.defaultLocale} (fixture contract requires it)`,
        },
      };
    }
  }

  return { ok: true, value: { destination, categories, places } };
}

/** Validate one destination's boats.json without throwing into UI code. */
export function parseBoatSchedules(raw: unknown): Result<BoatSchedule[]> {
  try {
    return { ok: true, value: boatScheduleFileSchema.parse(raw) };
  } catch (error) {
    return {
      ok: false,
      error: { message: `boats file invalid: ${zodMessage(error)}` },
    };
  }
}

/** Validate one destination's tides.json without throwing into UI code. */
export function parseTideSeries(raw: unknown): Result<TideSeries[]> {
  try {
    return { ok: true, value: tideSeriesFileSchema.parse(raw) };
  } catch (error) {
    return {
      ok: false,
      error: { message: `tides file invalid: ${zodMessage(error)}` },
    };
  }
}

function zodMessage(error: unknown): string {
  if (error instanceof z.ZodError) {
    return error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
  }
  return String(error);
}
