import { z } from "zod";

/**
 * Canonical destination identity. Keep this module free of relative imports:
 * Expo's config loader can load the package subpath without traversing the
 * rest of core's TypeScript module graph.
 *
 * The first entry is the default pilot. Adding identity here derives the id
 * union, schemas, and dedicated web variant everywhere else; fixture data and
 * visual tokens are still supplied by their owning packages.
 */
export const destinationDefinitions = [
  {
    id: "cotijuba",
    name: "Cotijuba",
    defaultLocale: "pt-BR",
    timeZone: "America/Belem",
  },
  {
    id: "serra",
    name: "Serra Vidraça",
    defaultLocale: "pt-BR",
    timeZone: "America/Sao_Paulo",
  },
] as const;

export type DestinationDefinition = (typeof destinationDefinitions)[number];
export type DestinationKey = DestinationDefinition["id"];

export const DESTINATION_IDS = destinationDefinitions.map(
  (definition) => definition.id,
) as [DestinationKey, ...DestinationKey[]];

export const DEFAULT_DESTINATION_ID = destinationDefinitions[0].id;

export const destinationIdSchema = z.enum(DESTINATION_IDS);

export type AppVariant = "flagship" | `${DestinationKey}-web`;

export const APP_VARIANTS = [
  "flagship",
  ...destinationDefinitions.map((definition) => `${definition.id}-web`),
] as [AppVariant, ...AppVariant[]];

export const appVariantSchema = z.enum(APP_VARIANTS);

/** APP_VARIANT selects the one destination a build serves. */
export function destinationForVariant(variant: AppVariant): DestinationKey {
  if (variant === "flagship") return DEFAULT_DESTINATION_ID;
  const id = variant.slice(0, -"-web".length);
  if ((DESTINATION_IDS as readonly string[]).includes(id)) {
    return id as DestinationKey;
  }
  // The type makes this unreachable for valid callers; retain a runtime guard
  // for plain JavaScript consumers such as Metro configuration.
  throw new Error(`Unknown APP_VARIANT "${variant}"`);
}
