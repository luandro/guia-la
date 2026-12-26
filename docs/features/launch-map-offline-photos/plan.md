# Plan: map, offline use and photos for the launch

| Part | Files | Proven by |
|---|---|---|
| 1. Map | `packages/map/`, `packages/widgets/places/src/map.tsx`, `apps/app/src/widget-hosts/places.tsx`, `apps/app/src/data/map-area.ts`, `tools/map-assets/` | The adapter and screen tests, `map-load.test.tsx`, `apps/app/e2e/map.spec.ts` with a stand-in for the tile host |
| 2. Offline use | `tools/offline/`, `packages/widgets/places/src/save-offline*.ts*`, `apps/app/src/lib/offline-worker.ts` | `tools/offline/offline.test.ts`, `apps/app/e2e/offline.spec.ts`, which switches the site off |
| 3. Photos | `apps/app/src/components/place-photos.tsx`, `tools/launch/site.ts`, `tools/launch/site-content.ts` | The component and site build tests, `apps/app/e2e/old-app-copy.spec.ts` |

- **Order:** 1, 2, 3, each on the one before. Failing tests first (D-15).
- **Risks:** not tried on a real phone. An iPhone may clear a site's saved copy after weeks without a visit. The riskiest step is the service worker, because a wrong one stays on visitors' phones; it always asks the network first for pages.
- **Rejected options:** Workbox, because it is a new dependency for about 250 lines. A still picture of the island, because the real map can be saved. Saving the map unasked, because the provider's terms want a person to start it.
