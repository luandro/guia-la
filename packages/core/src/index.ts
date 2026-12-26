// Relative imports are extensionless: Metro (app bundler) does not apply
// the TypeScript .js -> .ts mapping, while vite/vitest and tsc resolve
// extensionless sources fine.
export { SLUG_PATTERN, isSlug } from "./slug";
export { destinations } from "./destinations";
export type { DestinationRegistryEntry } from "./destinations";
export {
  parseBoatSchedules,
  parseDestinationDataset,
  parseTideSeries,
} from "./fixture-loader";
export type {
  DestinationFixtureFiles,
  DestinationFixtureLoader,
} from "./fixture-loader";
export {
  APP_VARIANTS,
  DEFAULT_DESTINATION_ID,
  DESTINATION_IDS,
  appVariantSchema,
  destinationDefinitions,
  destinationForVariant,
  destinationIdSchema,
} from "./identity";
export type {
  AppVariant,
  DestinationDefinition,
  DestinationKey,
} from "./identity";
export {
  CATEGORY_IDS,
  UI_LOCALES,
  categorySchema,
  contentEntrySchema,
  MAX_PLACE_PHOTOS,
  placePhotoSchema,
  siteContactSchema,
  destinationSchema,
  localeSchema,
  machineTranslatedFieldsSchema,
  placeSchema,
  reviewedFieldsSchema,
} from "./domain";
export type {
  Category,
  CategoryId,
  ContentEntry,
  Destination,
  DestinationData,
  Locale,
  Place,
  PlacePhoto,
  Result,
  ReviewedFields,
  SiteContact,
} from "./domain";
export { resolveContent } from "./content";
export type { ResolvedContent } from "./content";
export { BLANK_TEXT, isBlank } from "./text";
export {
  WEEKDAYS,
  boatScheduleFileSchema,
  boatScheduleSchema,
  tidePointSchema,
  tideSeriesFileSchema,
  tideSeriesSchema,
} from "./schedule";
export type { BoatSchedule, TidePoint, TideSeries, Weekday } from "./schedule";
