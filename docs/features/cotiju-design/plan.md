# Plan: the cotiju.app design

- **Order of work**, one pull request each:
  1. Theme, bottom bar and home page (#218, #219).
  2. Boats and tides (#226, #227).
  3. Places: kinds, search, list and drawn map, place page (#220 to #225), and
     the drawn map as the still map for when tiles can't load (D-30 e, f).
  4. Moto-taxi as individual drivers (#229), under the rule for naming a person
     (D-31).
  5. Weather (#228), once the owner picks a source.
- **Files of the first:** `packages/ui/src/{tokens,theme}`,
  `apps/app/src/app/[locale]/index.tsx`, `apps/app/src/app/_layout.tsx`,
  `apps/app/src/components/{bottom-bar,drawn-map,next-boats,river-strip}.tsx`,
  `apps/app/src/lib/{bottom-bar,river-day}.ts`,
  `apps/app/src/data/destination-art.ts`, `apps/app/assets/art`.
- **Files of the fourth:** `packages/contracts/src/{checked-content,local-service}.ts`,
  `packages/core/src/driver.ts`, `packages/db` (the `driver` column, migration
  0004), `apps/api/src/routes/v1/services.ts`, `tools/launch/content-sql.ts`,
  `packages/widgets/local-services`, `apps/app/src/widget-hosts/local-services.tsx`.
  Its risk is a person listed without a yes; the content file refuses that, and
  `checked-content.test.ts`, `launch.test.ts` and `screen.test.tsx` hold it.
- **Files of place details (#222) and new kinds (#220):**
  `packages/core/src/{domain,content,place-details,kind-icons,index}.ts`,
  `packages/ui/src/{tokens/types,tokens/schema,theme/presets,theme/resolve,index}.ts`,
  `packages/db/src/schema/places.ts`, `packages/db/drizzle/0005_place_details.sql`,
  `packages/contracts/src/{checked-content,local-service,place}.ts`,
  `apps/api/src/routes/v1/places.ts`,
  `packages/map/src/{contract,map.web}.tsx`,
  `packages/widgets/places/src/map.tsx`,
  `apps/app/assets/art/kind-{culture,attraction,service}.svg`,
  `apps/app/src/data/destination-art.ts`,
  `apps/app/src/components/{icon,kind-badge,place-card,places-top,still-map}.tsx`,
  `apps/app/src/app/[locale]/{index,places/[slug]}.tsx`,
  `apps/app/src/widget-hosts/places.tsx`,
  `apps/app/src/i18n/locales/*.json`,
  `tools/launch/{cloudflare,content-sql,site-content,sample-content}.ts`,
  `packages/fixtures/cotijuba/{categories,places}.json`.
  Public place reads require `?details=1` for extra fields to keep strict v1
  clients compatible. The rollback bookmark follows migrations and precedes
  content replacement so either Worker can read the restored data.
  Its risk is breaking an older site during `launch:back`; optional fields live
  in nullable `places.details`, keeping `places.content` strict and clean, and
  `schema.test.ts` and `launch.test.ts` prove older reads/inserts/updates work.
- **Tests that prove the first:** `river-day.test.ts`, `bottom-bar.test.ts`,
  `destination-art.test.ts`, `home.dom.test.tsx`, the raw-HTML checks of
  `s1-cluster-check.mjs`, and the journeys on a 320 px phone.
- **Riskiest step:** the navigator's room next to the bar, on every page.
- **Rejected:** a tab navigator (it would remount the widget routes that the
  registry composes); expo-image on the web (it leaves the exported page with no
  pictures); a curve through the tide's turns.
