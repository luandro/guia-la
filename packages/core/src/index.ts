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
export { resolveContent, resolveNote } from "./content";
export type { ResolvedContent, ResolvedNote } from "./content";
export { KIND_ICON_PATHS } from "./kind-icons";
export {
  PLACE_OFFERS,
  localizedNoteSchema,
  parseStoredPlaceDetails,
  placeDetailsSchema,
  placeOfferSchema,
  placeOffersSchema,
} from "./place-details";
export type { LocalizedNote, PlaceDetails, PlaceOffer } from "./place-details";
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
export { PAYMENTS, VEHICLES } from "./driver";
export type { DriverDetails, Payment, Vehicle } from "./driver";
