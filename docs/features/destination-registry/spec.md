# Spec: Destination registry and profile-scoped fixtures

- **Intent:** [intent.md](intent.md)
- **Requirements:**
  1. A literal, Expo-safe core identity module defines every destination's
     `id`, `name`, and `defaultLocale`. Destination ids, the default
     destination, dedicated `<id>-web` variants, the flagship mapping, and
     zod enums derive from those definitions rather than parallel unions or
     switches. The first definition is the default pilot destination.
  2. Core exports `destinations`, keyed by id. Each entry combines its identity
     definition with fixture loaders bound to that id. Loaders validate raw
     destination, boat, and tide data and reject fixture identity that
     disagrees with the registry. Core owns this validation so it never
     imports `@guia-la/fixtures` or concrete JSON.
  3. `destinationSchema`, app runtime `DestinationId`/schemas, and
     `app.config.ts` consume core identity. The Expo config imports the
     identity-only subpath because its loader cannot traverse the full core
     module graph; the real `expo config` test guards this boundary.
  4. UI preset ids and the preset registry derive from core destination ids.
     Palettes and splash colors remain visual assets, not destination
     identity. Adding a destination still requires its fixture data and
     visual tokens, but no coordinated identity union, enum, or variant-map
     edits.
  5. Each `packages/fixtures/src/profiles/<id>.ts` statically imports only
     that destination's JSON. The app imports `@guia-la/fixtures/profile`;
     Metro resolves that one specifier to the profile for the core-derived
     `APP_VARIANT` destination and delegates every other specifier unchanged.
     The package's default profile is Cotijuba for Vitest and other
     non-Metro consumers.
  6. The existing root `@guia-la/fixtures` API remains an all-fixtures API
     for shared tests and tools, with a compile-time exhaustive profile table
     over core `DestinationId`. It is not imported by production app data.
     Tests cover both directions: a profile loads its own data and rejects
     another id, every core id has a working root profile, and the production
     import path cannot pull the all-fixtures barrel into a dedicated bundle.
  7. The resolver is the narrow interim selector permitted as a documented
     Phase 06 alternative, not a composition system. Phase 06 may replace it
     with a generated explicit-static-import registry. No widget, route,
     permission, or runtime-flag composition is added here.
- **Design:** Core identity has no relative TypeScript imports, which keeps
  it usable by the Expo config loader. The full core registry attaches
  parsers to those same definitions. Fixture profile modules supply static
  JSON to the bound parsers through a shared profile factory. A small CommonJS
  Metro helper derives the selected module from core identity; keeping it
  separate makes the mapping directly testable without loading Storybook.
- **i18n:** No new user-facing strings. Existing developer-facing validation
  errors remain in English; localized fixture content and all six required
  locales are unchanged.
- **Flags:** No contradiction with SPEC.md sections 6-7. Exclusion is by
  absent imports, matching section 7 and Phase 06. This issue deliberately
  does not implement the Phase 06 generator or destination manifests.
