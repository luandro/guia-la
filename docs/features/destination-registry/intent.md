# Intent: Destination registry and profile-scoped fixtures

- **Problem:** Destination identity is repeated in core schemas, app config,
  runtime env validation, fixture loading, and UI presets. Those copies can
  drift, and the app's fixture loader statically imports both Cotijuba and
  Serra, so a dedicated build carries data it does not serve (GitHub #113).
- **Outcome:** `@guia-la/core` owns destination identity and exposes one
  `destinations` registry with each destination's id, name, default locale,
  and bound fixture loaders. App config, runtime validation, fixtures, UI
  presets, and tests derive identity from it. A dedicated app bundle follows
  one profile module with explicit static imports for only that destination.
- **Affected users and systems:** developers adding destinations; the Expo
  app config and Metro bundle; core domain validation; synthetic fixtures;
  UI theme presets; shared tests that intentionally access every fixture.
- **Constraints:** preserve the existing loader API for shared tests; keep
  synthetic data in `packages/fixtures`; do not introduce a core-to-fixtures
  dependency cycle; exclusion must come from not importing data, not runtime
  hiding or tree shaking. Full manifests, widget composition, generated
  routes, and profile generation remain Phase 06. No new visitor-facing copy
  or locale keys are needed (D-14 remains `en/pt-BR/es/fr/nl/de`).
- **Open questions:** None for this slice. Phase 06 will decide whether its
  generated static registry replaces the temporary fixture-profile resolver.
