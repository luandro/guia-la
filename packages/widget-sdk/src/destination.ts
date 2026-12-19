export function defineDestination<
  const T extends { id: string; widgets: string[] },
>(destination: T): T {
  return destination;
}
export function validateDestination(
  destination: { id: string; widgets: string[]; locales?: string[] },
  widgets: Record<string, unknown>,
  context?: {
    destinationFile: string;
    fixtureFile: string;
    fixture: { id: string; locales: string[] };
  },
): void {
  const source = context?.destinationFile ?? `Destination ${destination.id}`;
  if (
    context &&
    (destination.id !== context.fixture.id ||
      !destination.locales ||
      destination.locales.length !== context.fixture.locales.length ||
      new Set(destination.locales).size !==
        new Set(context.fixture.locales).size ||
      destination.locales.some(
        (locale) => !context.fixture.locales.includes(locale),
      ))
  ) {
    throw new Error(
      `${source} disagrees with ${context.fixtureFile} on id or locales`,
    );
  }
  const routes = new Set<string>();
  for (const id of destination.widgets) {
    if (!Object.hasOwn(widgets, id)) {
      throw new Error(`${source} references unknown widget ${id}`);
    }
    const widget = widgets[id] as {
      routes?: { pattern: string }[];
      capabilities?: string[];
    } | null;
    for (const route of widget?.routes ?? []) {
      if (routes.has(route.pattern))
        throw new Error(`${source} has duplicate route ${route.pattern}`);
      routes.add(route.pattern);
    }
    for (const capability of widget?.capabilities ?? []) {
      if (!Object.hasOwn(capabilityMapping, capability))
        throw new Error(`${source} has undeclared capability ${capability}`);
    }
  }
}
import { capabilityMapping } from "./definition.js";

export function defineProfile<
  const T extends {
    id: string;
    destinations: readonly { id: string; widgets: readonly string[] }[];
  },
>(profile: T) {
  return {
    ...profile,
    widgets: [
      ...new Set(
        profile.destinations.flatMap((destination) => destination.widgets),
      ),
    ],
  };
}
