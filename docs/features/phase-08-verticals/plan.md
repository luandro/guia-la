# Plan: Phase 08 visitor widget verticals

- **Files that change:** This packet describes future edits in the table. Paths used for new modules are proposed. The current planning change consists of intent, spec and plan.
- **Order of work:** Land prerequisites and gates first. Commit each behavior's failing test before its implementation, then quote the red and green runs in PR evidence under D-15.
- **Tests that prove it:** Use the exit matrix below against versioned public fixtures and the actual composed web and Android entry points.
- **Risks and the riskiest step:** S6 is the first technical risk and has an explicit fallback. Snapshot validity and contact publication carry the largest data risks.
- **Rejected options:** See below for choices excluded from this slice.

## PR units

In this table, **W** means `packages/widgets/`, **API** means `apps/api/src/`, and **C** means `packages/contracts/src/`. Client operation changes include generated output in `packages/api-client/src/`. Each lettered unit targets about 300 changed lines or fewer. If tests, catalogs or generated output force a split, update this plan in the same commit and keep each behavior with its red-first test and complete locale coverage.

| ID | Depends on | Files or surfaces | Red tests first | Main risk | Tier |
| --- | --- | --- | --- | --- | --- |
| 08-0 Gates | Phase 06 landing, Phase 05 harness | `tools/` and existing CI gates | Missing locale, forbidden import and web key leak fail | False-green jobs | HARD |
| 08-1a S6 experiment | 08-0 | Scratch dev build, `docs/spikes/S6.md`, D-05 evidence pointer (100–250 lines). Record the EAS project linkage and native build route, both available since #96. Use authorized local dev builds where available. | Record offline-region, restart and attribution results on Android/iOS, or exact build, licensing or offline-pack blocker. Verify the D-05 link resolves to the pilot cost worksheet with traffic assumptions, quota and measured or bounded cost. | Native support and tile rights | HARD |
| 08-1e Upstream comparison | Phase 07 source inventory | `docs/spikes/08-upstream-providers.md` (80–150 lines) | Provider worksheet audit described below | Unlicensed or unbounded upstream use | Non-hard |
| 08-1d Map decision and contract | 08-1a report, including a blocked report, 08-1e | S6 disposition and `packages/map/src/contract.ts` | Reject malformed geometry. Apply the tile-provider decision checks below. Choose MapLibre only with qualifying evidence, otherwise choose licensed static map plus external maps links. | Premature dependency or provider choice | HARD |
| 08-1b Web adapter | 08-1d | `packages/map/src/map.web.tsx` and adapter tests | Marker/link actions in selected mode; unavailable tiles retain usable controls | Attribution and export | HARD |
| 08-1c Native adapter | 08-1d | `packages/map/src/map.native.tsx`, adapter tests and selected-mode SDK/manifest declarations | Offline region or local static asset with network disabled, plus external map intent. Fallback requires no MapLibre native dependency. Record device evidence when a build is available. | Native boot | HARD |
| 08-2p Places inventory paging | 08-0, 08-8ci | Places cursor using the read boundaries below, with `packages/db/src/repository.ts` and paging tests in preparation | Enumerate published eligible slugs past the existing list limit, enforce destination-scoped stable order and explicit exhaustion | Silent inventory truncation | HARD |
| 08-2g Places gallery preparation | 08-0, 08-8ci | Proposed `C/place-gallery.ts`, versioned `packages/fixtures/<destination>/place-galleries.json`, fixture assets and validator tests. Split contract tests from fixture validation if needed. | Reject missing assets, absolute references, references escaping the destination gallery directory, and invalid localization or rights metadata. Verify stable HTTPS resolution from the configured public media origin and include an API-only place with cleared photos and one with no photos. Run and attach output from `bash ./scripts/check-legacy.sh` with the actual catalog and checked-in assets. | Unlicensed or inaccessible photos | HARD |
| 08-2s Places gallery asset serving | 08-2g | Worker static asset packaging, destination-scoped gallery paths, local HTTPS fixture serving and target publication evidence. Follow the Places cutover boundaries below. | Build the allowlisted asset tree from a clean checkout, reject missing inputs and prove unauthenticated fetch and decode on the fixture origin. | Valid catalog pointing to unavailable assets | HARD |
| 08-2h Places gallery read | 08-2s | `C/place.ts`, `C/operations.ts`, `API/routes/v1/places.ts`, API gallery catalog loader, Places route/operation tests and generated artifacts. Land loader and catalog tests ahead of the wire change if needed. | Default response still parses under the existing strict schema. Opt-in exposes localized ordered photos and credits for a published API-only place, an empty array for no photos and no gallery from another tenant or unpublished place. | Media disclosure or client breakage | HARD |
| 08-2i Places export inventory | 08-2p, 08-2h | `tools/export-place-inventory.ts`, generated per-destination public inventory and tool test | Follow inventory cursors to exhaustion and validate and freeze each slug's gallery-bearing public detail in all six locales; fail export on incomplete reads, mismatches or duplicate slugs | Missing pages or cross-tenant inventory | HARD |
| 08-2a Places list | 08-2i, 08-8ci | `W/places/src/directory.tsx` and directory test | Search, typed category, partial reads and web inventory membership. Record snapshot size and device search timings as described below. | Unexported slugs exposed | HARD |
| 08-2b Places detail | 08-2a, 08-8ci | `W/places/src/detail.tsx`, actions and detail test | Native detail requests opt-in gallery and renders the API-only fixture photos, alt text and credit. Verify empty gallery, failed image load, provenance and safe localized share link. | Broken deep links | HARD |
| 08-2j Places export bootstrap | 08-2i | Local API startup and existing export job wiring. Use the cutover boundaries below. | Fresh fixture API and profile inventory available to every CI export path | CI relies on a deployed API | HARD |
| 08-2m Places metadata preparation | 08-2i | Extract and test reusable localized Places metadata helpers with the existing route and fixture inputs | Preserve localized canonicals, Open Graph and six alternates plus x-default | Metadata drift | HARD |
| 08-2e Places route cutover | 08-2b, 08-2j, 08-2m, 08-8ci | Existing localized Places routes, S1 and cluster checker inputs, and `apps/app/e2e/no-js.spec.ts`; use the cutover boundaries below | One route owner; deleting an API-only exported detail fails S1; API-only slug linked by directory and exported in all six locales with JS disabled, six hreflang links plus x-default, localized OG fields and correct alternate locales. Raw HTML includes the populated gallery with HTTPS image URLs, localized alt text and credit. On a clean fixture run, fetch and decode the image at its emitted URL. Attach D-14 page counts and export timings. A second API-only slug with an empty gallery keeps a usable detail. | Metadata drift | HARD |
| 08-2c Places map | 08-2e, 08-8ci, 08-1b and 08-1c in selected mode | W places map and manifest | Markers or fallback place actions open detail; list survives unavailable basemap | Permission and bundle drift | HARD |
| 08-3a Boat provenance and reads | 08-0, 08-8ci | Read units below, plus separate `C/boats.ts` and `API/routes/v1/boats.ts` next-departure provenance change with contract and `apps/api/test/boats-route.test.ts` coverage | Each departure carries source and checked-at from its matching published schedule; validate scope and bounds. Default wire shape still parses with the existing strict schema. Opt-in provenance parses with the new schema. | Wrong schedule provenance | HARD |
| 08-3b Transport screens | 08-3a, 08-8ci | Separate next card and schedule list/detail PRs in W transport with component tests | Local day boundary, no service, invalid/expired result and correct provenance independently on next card and route detail | Wrong travel advice | HARD |
| 08-4p Tide status prerequisite | 08-0, 08-8ci | Preparation, storage/ingest, HTTP and cutover rehearsal below | Station A success cannot mask station B failure or supply its last-good fetch. Rehearse fresh-schema bootstrap and, separately, a legacy upgrade and rollback with Tide reads and ingest paused across mismatched versions. | Cross-station status | HARD |
| 08-4a Tides | Widget boundary (#156); 08-4p and 08-8ci before route wiring and 08-8w (split below) | W tides, tide fixtures and curve tests | Series ends mid-month, expires after midnight, matching-station failed fetch, source and checked-at | Reviving expired predictions | HARD |
| 08-4b Weather card | 08-4a, 08-8ci | W tides weather card, component test and catalogs | Missing feed gives localized unavailable state with no values | Implying live coverage | HARD |
| 08-5a Services read | 08-0, 08-8ci | Read units below | Published/tenant scope and consent-safe projection | Contact disclosure | HARD |
| 08-5b Services screen | Widget boundary (#156) and 08-5a; 08-8ci before route wiring and 08-8s (split below) | W local-services and component test | No call action without public contact; intercepted synthetic intent; provenance | Unintended calls | HARD |
| 08-6a Snapshot core | 08-0, 08-8ci | `packages/core/src/public-snapshot.ts` and unit tests | Version, tenant/locale/query isolation, atomic writes, boat/tide expiry | Stale answers reused | HARD |
| 08-6b Web offline | 08-6a | App shell, Workbox and web storage adapter test | Warm load offline, cold load bounded and no editor cache | Shell/storage mismatch | HARD |
| 08-6c Native offline | 08-6a | App native storage adapter and emulator persistence test | Airplane mode after restart; malformed cache isolated | Device persistence | HARD |
| 08-6p Places snapshots | 08-2c, 08-6b/c | W places list/map and detail loaders in separate PRs with loader tests | Cache current search inventory and visited details; cached detail opens after restart and map works without tiles | Offline dead ends | HARD |
| 08-6t Transport snapshots | 08-3b, 08-6b/c | W transport next loader and schedule list/detail loaders in separate PRs with loader tests | Expired next suppressed; cached schedule retains provenance and validity | Stale departures | HARD |
| 08-6w Tides/weather snapshots | 08-4b, 08-6b/c | W tides loaders and offline tests | Expired curve suppressed, weather unavailable offline | False current data | HARD |
| 08-6s Services snapshots | 08-5b, 08-6b/c | W local-services loader and offline test | Directory remains navigable with cached synthetic records and original timestamps | Missing offline directory | HARD |
| 08-7p Trail storage | 08-0, 08-8ci | `packages/db/src/schema/local.ts`, next `packages/db/drizzle/` migration and DB migration tests | Upgrade existing rows, round-trip geometry/elevation, reject invalid shapes at the appropriate validation boundary | Invalid geometry or destructive upgrade | HARD |
| 08-7a Trails read | 08-7p | Read units below | Tenant scope, malformed geometry and unpublished rows | Invalid public payload | HARD |
| 08-7b Trails screen and snapshots | 08-7a, 08-8ci, 08-1b and 08-1c in selected mode, 08-6b/c | W trails list/detail, Serra manifest and a separate W trails snapshot loader PR with its own test | Cached geometry and elevation remain available with missing tiles | Coupling geometry to tiles | HARD |
| 08-7c Guides read | 08-0, 08-8ci | Read units below | Published-only Serra scope and public field allowlist | Personal details leaked | HARD |
| 08-7d Guides screen and snapshots | 08-7c, 08-8ci, 08-6b/c | W guides directory, Serra manifest and a separate W guides snapshot loader PR with its own test | Synthetic label, provenance and cached/empty states | Demo mistaken for real directory | HARD |
| 08-8a Shared state | 08-0 | `packages/ui/src/async-state.tsx` and unit tests | Hung read settles under five seconds and retry recovers | Unbounded loading | HARD |
| 08-8ci Web CI gate | 08-0, 08-8a | Playwright launch and reporting, existing workflow wiring and a Phase 06 placeholder proof. Use the failure gate boundaries below. | A planted timeout or missing retry control on the placeholder fails CI and still publishes the report. A working error/retry path passes. | False-green evidence | HARD |
| 08-8n Android runner and S13 | Phase 06, recorded owner authorization | Runner builds, emulator install and S13 smoke. Use the Android activation boundaries below. | Evidence of a clean-runner APK boot and measured S13, with a recorded activation decision | Missing binary or flaky runner | HARD |
| 08-8m Maestro proof | 08-8ci, accepted 08-8n and recorded activation | Dedicated test-only native screen, Maestro flow and reports on the approved cadence. Use the Android activation boundaries below. | Red and green native failure/retry proof | False-green native evidence | HARD |
| 08-8k Android artifact scan | Accepted 08-8n and recorded activation | Android artifact workflow and scanner below | Packaged synthetic key fails, clean APK passes | Unscanned native artifact | HARD |
| 08-8b State matrix | 08-8k, 08-8p/t/w/s/r/g | Evidence index and cross-widget isolation test only | Reject missing screen/platform evidence. Inject one endpoint 5xx and show adjacent widgets work. | Partial route coverage | HARD |
| 08-9 Freshness | 08-6p/t/w/s, 08-7b/d | Config, dataset payload/snapshot and rendering units below | Distinct thresholds in composed profiles, dataset and record provenance, threshold edges and retained cached timestamps | False freshness | HARD |
| 08-10f API-backed flags | Phase 06 switcher, merged Phase 07 destination API, 08-8ci | Flag provider and flagship switcher browser tests | Switch tenants using distinct API responses. Ignore an enabled flag for a widget excluded from the active destination and discard late responses. | Fixture provider masks integration or state leaks between destinations | HARD |
| 08-10 Exclusion | 08-10f, 08-2c, 08-3b, 08-4b, 08-5b, 08-7b/d | `tools/` compose/exclusion harness, three export profiles and deep-link smoke | Inject excluded sentinel; reject omitted routes and runtime attempts to surface them | Exclusions pass on wrong export | HARD |
| 08-11 Docs and handoff | 08-1e, 08-8b, 08-10 | W READMEs, widget/onboarding docs and evidence index | Existing docs verifier and evidence audit | Missing rollout evidence | Non-hard |

### Read boundaries

Apply these boundaries to each public endpoint in these units:

| Unit | Mounted endpoint PRs |
| --- | --- |
| 08-2p | Places inventory cursor |
| 08-3a | Boat schedule list, then route detail in its own PR |
| 08-5a | Local services directory |
| 08-7a | Trails list, then detail in its own PR |
| 08-7c | Guides directory |

Prepare schemas, fixtures and any repository changes before exposing operations.
Keep the handler, classification, probes and generated artifacts in the same
PR when changing an existing operation too, including the Places gallery
(08-2h) and next-departure provenance (08-3a).
Budgets include tests and generated changes. If an endpoint approaches the
budget, extract unregistered projection/query helpers with unit tests into
preparation. Keep the mounted operation and its gate artifacts together, and
record any remaining generator-driven overage in the plan.

| PR | Files | Test boundary | Budget |
| --- | --- | --- | --- |
| Schema preparation | One of `C/{place,boat-schedules,local-services,trails,guides}.ts` and contract exports as needed | `C/public-reads.test.ts` validates shapes and bounds without changing the operation registry. | 60–180 lines |
| Fixture preparation | One resource fixture under `packages/fixtures/<destination>/` and its validator/seed tests. Reuse Places fixtures for cursor coverage. | Cotijuba schedules/services, Serra trails/guides. Validate shapes, rights/labels and known provenance. Trail seed tests round-trip geometry and ordered elevation. | 60–200 lines |
| Repository or projection preparation where needed | `packages/db/src/repository.ts` or unmounted API helper and focused tests, in separate PRs if needed | Cursor stable destination-scoped order and exhaustion beyond the list limit, or resource projection and malformed-row checks. | 80–250 lines |
| One endpoint | `C/operations.ts`, `API/routes/v1/<resource>.ts`, `API/app.ts` mount wiring as needed and `API/route-table.ts`, `packages/api-client/src/operations.gen.ts` and `packages/contracts/openapi.json` via `pnpm api:generate` | Extend `apps/api/test/operations.test.ts` with success/error probes for the operation and keep registry, route table and mounted routes in parity. Add a focused route test for bounds, published visibility, tenant isolation and allowlist as applicable. Run route parity, client codegen and OpenAPI snapshot gates together. | About 300 lines |

### Gate inputs at each widget cutover

The screen or integration PR that first changes an expected input owns the
corresponding gate change and red/green proof. Apply this rule to both fallback
and selected-mode routes, and to later changes in snapshot and freshness units.

| Unit | Changed gate inputs and required proof |
| --- | --- |
| 08-2i | Inventory generator tests cover paging and all locales. Existing export consumers continue using their current inputs until 08-2j/e. |
| 08-2j | Feed every CI and local export entry point, including `scripts/visual.sh`, the profile's fixture API inventory. Keep the production-shaped dist and scan environment paired for bundle and credential scans, and the scratch exports, manifests and maps paired for exclusion. Assert missing or cross-profile inputs fail and the visual run reaches compare mode. |
| 08-2e | Switch both S1 inputs and Places route ownership together. Update exclusion route expectations for the canonical localized route and generated alias disposition in the same PR. Scan the new dist, including generated public assets and chunks, with existing bundle rules. Verify a synthetic key in the emitted output fails the scan and that the clean output passes. |
| 08-2c, 08-3b, 08-4a/b, 08-5b, 08-7b/d | In each affected screen PR, update compose/manifest and exclusion inputs for its route patterns, sentinel reachability, capabilities and native dependencies. Run all three source-mapped profile checks. Route expectations for dynamic segments use seeded API records. Update visual scenario data and capture assertions when that screen consumes API responses. Supply route/component strings and API state mappings with all six locale keys and a missing-key red case when changing the expected key set. |
| 08-6p/t/w/s, 08-7b/d snapshot PRs, 08-9 rendering PRs, 08-10f | Keep offline, stale and flag-dependent journey and visual fixtures with the behavior change. Update affected locale keys and composed catalog checks alongside the new states. Exercise the emitted artifact and included/excluded routes when the change affects them. |
| 08-10 | Aggregate the per-widget checks against the final profiles. Prove excluded-sentinel sabotage and Serra direct-route absence on those exports. |

All UI cutovers run existing i18n parity and compose against the edited
catalogs. Add or retire expected keys alongside the screen, including
`stringKeys`, accessibility labels and the localized API-reason mapping.
The generic bundle scanner continues to inspect the actual production-shaped
artifact. If a PR adds an asset format or output path the scanner would miss,
extend its input coverage and prove detection in that PR. Source-mapped
exclusion evidence uses separate output. S1 remains the Places SEO verifier.

**08-5b split (2026-12-21).** The 08-5b widget PR lands ahead of 08-8ci
and does not wire the route: the generated local-services route stub still
renders the empty state. The PR owns the screen (directory, call action only
for a published phone, intercepted call intent, provenance, no login), its
loader against the 08-5a client with a local four-second deadline and retry,
and the six locale catalogs. Route wiring (API base and the loader in the
generated stub) and this row's compose, manifest and exclusion obligations
from the table above move to 08-10f and 08-2j, with the tides split under the
tide status prerequisite. Their acceptance tests: the wired route renders the
directory from seeded 08-5a records in each locale, maps every loader
reason to its localized state, and the three source-mapped profile checks
and the excluded-sentinel check pass with the local-services routes. 08-8a
replaces the local deadline. 08-6s and 08-8s need 08-8ci and the wiring.

### D-26 and D-27 baseline and integration audit

08-0 records the exact merged Phase 06 and Phase 07 evidence and reruns the
local checks below before widget work consumes those contracts. Where evidence
is missing, require the named focused test before relying on the contract.
Phase 07 prerequisites retain their existing scope and authorization.

| Decision obligation | Unit | Named test or evidence |
| --- | --- | --- |
| D-26 routes and destination-owned composition | 08-0, 08-2e, 08-10 | Compose rejects fixture slug/locale disagreement and generated/hand-written route collisions. Load generated JS through app config. Assert one localized Places owner at cutover and compare profile manifests with generated routes. |
| D-26 workspace names, dependencies and capabilities | 08-0, 08-1b/c, 08-2c, 08-7b | Check six packages resolve under the workspace glob, reject unsupported capabilities and undeclared native dependencies, and verify SDK mapping for location, maps and offlineMaps. Attach license, maintenance and audit evidence to any D-25(b) dependency PR. |
| D-26 contract, analytics and localization | 08-0 and each screen PR | Manifest validation rejects missing required fields. Assert optional analytics stays empty. Verify six namespaced catalogs, generated merge and app i18n wiring, with missing-key rejection and unchanged hand-authored catalogs on compose. |
| D-26 flagship, runtime flags and boundaries | 08-0, 08-10f, 08-10 | Lint rejects forbidden static and dynamic imports using existing ESLint gates. API-backed switch test covers query precedence, localStorage persistence and exclusion despite an enabled API flag. Check native picker remains deferred and D-07 remains proposed. |
| D-26 native build and spend constraints | 08-1a, 08-8n | Readiness check records the S5 linkage/build blocker or qualifying evidence and checks authorization and cost before any cloud run under D-08. |
| D-27 migration records | 08-0, 08-4p, 08-7p | Local migration replay records names/hashes in `migrations_log` on node:sqlite and workerd D1. Verify remote rollout uses Wrangler's `d1_migrations` and retains the owner-only execution gate by auditing the runbook and any authorized owner evidence. |
| D-27 published-place PATCH | 08-0 Phase 07 prerequisite audit | Link and replay red-first published-place PATCH regression evidence. Check same-destination non-creator editor access (if D-28 is approved: its denial, and the suggestion path instead) and cross-destination denial, rejected ineligible/consent-invalid resulting rows with unchanged version and audit, and concurrent same-version edits to a published row with one valid winner. Existing generic draft CAS evidence alone cannot satisfy the published-row test. |
| D-27 station-scoped tides | 08-4p | Run the two-station migration/write parity cases on node:sqlite and workerd D1 plus HTTP selected-station and last-good isolation tests before 08-4a. |

PR #101 commit `d7baf5f` already supplies published-row concurrency evidence: `packages/db/src/parity-cases.test-helper.ts:375` interleaves version-1 edits and verifies the eligible winner, version 2 and one audit row at `packages/db/src/parity-cases.test-helper.ts:400–429`. The same commit adds the after-read locale change case at `packages/db/src/parity-cases.test-helper.ts:433`.

### Additional focused checks

- **08-1d/b/c map adapter tests:** Use the shared typed contract outside the Expo route tree. Check attribution, native offline region or static asset, marker and external maps actions, and usable controls on tile failure. Record D-05 and D-10 evidence without changing decision status.
- **08-2g/i, 08-3a, 08-4a, 08-5a and 08-7a/c fixture conformance:** Validate fixture/schema parity, explicit public rights or synthetic classification, dataset `generated_at` and labeled fixture source. Include no photos, singleton category, no Sunday service, mid-month tide cutoff and no public contact. Verify Serra data is visually distinct and tenant scoped.
- **08-3a and 08-4a destination time checks:** Confirm America/Belem against IANA data and document UTC cron handling. Freeze server time around 21:00 local, weekday rollover, validity and exception edges. For expiry QA advance the fixture clock and change device date beyond validity. Assert the explicit unavailable-after date and unchanged provenance.
- **08-6b/c cache policy tests:** Assert network-first HTML, stale-while-revalidate static chunks and precached shell/public snapshots, with isolation headers preserved. Reject editor data and web SQLite. On native verify warm content after restart in airplane mode and keep navigation available.

### Places cutover boundaries

Land 08-2j ahead of 08-2e. Run the fixture API and inventory generation in
each clean-runner job that produces a Places web export. Allocate a fresh
local database, apply the repo schema, seed published Places and galleries
from the versioned fixtures, start the API on loopback and wait for readiness.
Generate and validate inventory before invoking Expo and stop the API on job
exit. Resolve enabled destinations from the composed profile. Cotijuba-web
gets Cotijuba, Serra-web gets Serra, and flagship gets both in isolated output.
Keep the fixture API base build-only so it cannot become a deployed runtime URL.

08-2s builds the Worker static asset directory from the validated gallery
allowlist, with stable paths scoped by destination. Serve the same directory
layout over local HTTPS in clean fixture jobs with a test trust root and the
fixture origin configured as the trusted media origin. In 08-2e, read the
image URL from the API-only place’s exported HTML and fetch it anonymously
with cache disabled. Require a successful image response and decoded nonzero
dimensions. Removing the served asset or substituting corrupt bytes must fail
the gate. Keep fixture-origin output for CI only.

For each remote target, 08-2s owns the asset publication gate. Obtain a recorded
owner yes for the Worker configuration and deployment under item 11, and for
credentials under item 2 or DNS under item 6 if needed. The owner deploys the
asset-serving revision with gallery exposure disabled, verifies the allowlisted
asset inventory at the configured public HTTPS origin, and records anonymous
fetch-and-decode evidence before enabling 08-2h and publishing gallery-bearing
exports. Local integration can proceed with the fixture origin while remote
publication is pending. Keep gallery assets available across the serving
revisions that emit their URLs.

| PR | Files or surfaces | Test boundary | Budget |
| --- | --- | --- | --- |
| 08-2j API bootstrap | Proposed `tools/places-export-api.*`, its tests and existing API fixture/seed helpers | Start an empty local instance and prove both tenants expose fixture inventory and gallery data. Fail on seed/start/readiness errors and exercise teardown. | 100–250 lines |
| 08-2j export wiring | `.github/workflows/ci.yml`, shared export entry point in `tools/` and its tests. Land the shared entry point first and split workflow consumers by job if needed. | Use the bootstrap and 08-2i inventory generator for the S1/scan path, three source-mapped exclusion exports, Playwright and app axe exports. Preserve each job's dist path and profile isolation. Fail on missing or mismatched inventory. | 100–300 lines per PR |
| 08-2j visual export wiring | `scripts/visual.sh` and shared entry-point integration tests in `tools/` | Invoke the same fixture-backed entry point inside the pinned visual container for the clean Cotijuba export. Assert seeded inventory is present before Expo and fixture failures stop the run before Playwright. Preserve `apps/app/dist` and compare mode. | 80–250 lines |
| 08-2m metadata helpers | Existing localized Places metadata and focused helper tests | Extract helpers with the existing route and fixture inputs. Assert localized canonicals, Open Graph and all alternates. | 80–200 lines |
| 08-2e verifier preparation | `scripts/s1-assert.sh`, `scripts/s1-cluster-check.mjs` and focused verifier tests | Add explicit inventory-input support to both verifiers and exercise it on a test export. Keep the existing checks on their current route source until cutover. | About 300 lines |
| 08-2e browser preparation | `apps/app/e2e/no-js.spec.ts` and focused test helpers | Factor shared metadata and gallery assertions while keeping the existing route coverage active. | About 300 lines |
| 08-2e route cutover | Localized Places routes, static params, metadata helper integration, S1 callers, exclusion expectations and activation of the API-only no-JS cases | Switch route ownership and both S1 inputs together. Activate the API-only slug, gallery and empty-gallery checks in the same PR. Exercise the owner-authorized takedown sequence in a fixture test target. Prime the cache, unpublish the API-only slug, rebuild and deploy the export, purge the affected URLs, and verify all six direct URLs stop serving the place with JavaScript disabled. | About 300 lines |

08-2j stages inventory production without changing S1's legacy route expectations.
08-2e switches static params, initial HTML and both verifiers together. Pass the
same destination-scoped inventory artifact used by Expo to both verifiers,
including the expected default locale for the cluster checker. Reject missing,
invalid or mismatched inventory without falling back to the legacy Places
fixture or inferring expected slugs from the HTML. Check every inventory slug
in all six locales, including list links and reciprocal metadata. From a clean
passing export, remove one API-only detail HTML file while leaving inventory
and list links intact. Require S1 and a direct cluster-check run to fail with
that missing page, then restore it and require both to pass.

In 08-2a, test client-side search over the destination snapshot with typed
category filters. Record row count, serialized bytes and representative device
query timings for both destination snapshots, including the measurement device
and fixture version. Keep search on-device in v1. Review measured content size
and device timings before proposing server-side search.

At the 08-2e head attach clean-runner logs for `cotijuba-web`, `serra-web`
and `flagship` showing seed/readiness, inventory generation, export and the
existing exclusion and browser smoke results, plus green S1, Playwright and
app axe export paths. For D-14, record total S1 HTML pages and localized
Places index and detail page counts by destination and locale for each profile.
Show the six-locale count alongside the default-locale count. Record elapsed
Expo static export time for each profile at the pre-cutover baseline and at
the cutover head, with page-count and timing deltas. Use the same clean-runner
configuration and fixture revision, record both commit SHAs and the expected
slug counts, and time fixture API startup and inventory preparation separately
from Expo. Attach the visual job run at the exact 08-2e head
showing fixture startup, inventory validation, the clean Cotijuba export
and Playwright reaching screenshot comparison. Record the comparison result
and obtain owner acceptance for any changed baselines. Run the no-JS
assertions against the cutover output.
CI obtains all required data from the local fixture API without deploy access.

### Deliberate-failure gate boundaries

Land the 08-8ci Playwright proof before the first Phase 08 feature PR. Use a Phase 06 placeholder through the
composed app, with a test-only fixture loader using 08-8a. Exercise a stalled
request and recovery. Capture a red CI run with a planted timeout or missing
retry control and a green run with the working flow. A missing assertion
result, skipped case or failed deadline fails the job, and reports upload on
failure. The Playwright PR owns `apps/app/e2e/`, `tools/` and
`.github/workflows/ci.yml`, including the placeholder probe and report
checks. Target about 300 lines and split shared setup with its tests first
if needed. The Android track has its own prerequisites and cadence below.

Every screen uses AsyncState. Each screen PR adds a focused Playwright assertion and
records its run at the PR head. For a data screen inject a slow or
unreachable API response and assert visible error and retry in under five
seconds, then restore the fixture response and prove recovery. Use route interception or a rebuild with the unreachable Expo public base. Check empty data shows a localized editor hint and leaves navigation usable. Exercise
unavailability for surfaces without a feed or with missing tiles. Keep the
screen, its component test and focused CI case together. Split schedule list
from route detail and trail list from trail detail as needed. Put shared
helpers with their own tests in earlier units to stay near 300 lines.
Record each screen's Android assertions as pending until they run on the
approved cadence. The later evidence units add complete offline, stale and
expiry journeys.

### Android activation boundaries

Android activation is route B, the runner-built app, measured under the
[Phase 05 native E2E outcome](../../pipeline/simulators.md#phase-05-outcome-prototype-measured-decision-pending).
The S13 acceptance criterion is agreed: at most 1 failure in 20 runs, above
which the quarantine protocol applies. The smoke flow runs weekly and on
manual dispatch, and is not required on pull requests; iOS stays deferred.
Record the decision, evidence and approved cadence with the prototype
results. Use release-candidate runs for Phase 08 acceptance and nightly runs
if the owner selects that cadence. Scheduled Android runs are outside the
per-PR gate. The owner may instead select the EAS binary route; its
`EXPO_TOKEN` and project link exist. That route still needs clean-runner
install and S13 evidence before 08-8m.

| Unit | Files or surfaces | Test boundary | Budget |
| --- | --- | --- | --- |
| 08-8n runner binary | Proposed `tools/android-ci-build.*`, its tests and a dedicated manually dispatched workflow in `.github/workflows/` | On clean Linux, compose flagship, run Expo prebuild and Gradle, and produce an installable APK with its commit SHA. Prove missing or failed output stops the job. | 100–300 lines |
| 08-8n emulator and S13 | Same workflow, emulator/install tooling in `tools/` and `.maestro/android-launch.yaml` | Install the APK on the KVM emulator, boot the composed app and run the launch smoke about 20 times. Capture passes, failures and minutes per run. Fail on a missing APK or unusable emulator. Record S13 against the agreed criterion. | 100–300 lines |
| 08-8m test screen | Composed Android app, fixture-only build entry and route tests | Open a dedicated AsyncState fixture screen in the CI build even after replacing all six placeholders. Test stalled read, visible retry and recovery. Assert the route and fixture controls are absent in production composition. | 80–220 lines |
| 08-8m Maestro proof | `.maestro/`, `tools/` and the Android workflow | Build the fixture-enabled app from the candidate SHA using the proven binary path. Drive the dedicated screen through planted failure and normal recovery. Upload reports even on failure. Missing or skipped assertions fail the job. Record proof SHAs and run IDs. | About 300 lines |
| 08-8k Android artifact scan | `tools/bundle-scan/`, scan tests and Android artifact workflow after 08-8n | Scan the actual APK from the approved cadence and every Android candidate handed to QA or release, including the production-shaped APK. Bind results to commit and APK checksum. Use the packaged-key proof below. Split scanner tests and workflow integration if needed. | About 300 lines per PR |

**Packaged-key proof (08-8k).** Inspect the unpacked APK inventory, including the
embedded JS or Hermes bytecode and packaged assets. Reuse existing secret
rules and redaction. Extract compiled bundle strings and inspect packaged
resource formats that can carry strings. Fail on a missing bundle, extraction
failure or unhandled bundle/asset encoding. Record what was inspected and
explicitly account for non-string binary assets. A CI-only build that inlines
a synthetic provider key into a reachable module must fail after packaging,
including in the configured Hermes build. A clean counterpart must pass.
Exercise a synthetic hit in a packaged asset as well. Require redacted red/green
reports with the inspected artifact checksums. Apply the same packaged-bundle
check to any iOS candidate produced under 04b.

### Freshness boundaries

| 08-9 unit | Files | Red tests first | Budget |
| --- | --- | --- | --- |
| Config | `packages/widget-sdk/src/destination.ts` and config tests, `destinations/{cotijuba,serra}/destination.ts`, `tools/compose/{compose.mjs,compose.test.ts}`, profile goldens and active-destination config wiring | Reject missing, zero, negative and fractional thresholds for enabled widgets. Compose distinct values for two widgets in one profile and different values for Places in Cotijuba and Serra. Verify flagship preserves both Places values when switching destinations. | 100–280 lines |
| Dataset metadata and snapshots | Producer-owned, versioned `packages/fixtures/<destination>/dataset-publications.json` manifests keyed by dataset, shared schema in `C/`, Worker build and lookup for fixture-published datasets, Tide route lookup of successful ingest metadata scoped to the destination and station, snapshot validation in `packages/core/src/public-snapshot.ts`, then one producer/endpoint PR each with contracts, fixtures, route tests and generated artifacts for changed operations | Dataset source and checked-at validate independently, survive an empty result and round-trip unchanged through snapshots even when record timestamps and cache age differ. Exercise missing and invalid dataset metadata. On the same Worker revision, assert a successful Tide ingest advances dataset checked-at, a failed or superseded attempt leaves it unchanged, and a day without a usable curve retains dataset provenance without changing observation timestamps or expiry rules. Wire changes follow the endpoint boundary above and preserve strict clients via opt-in where needed. | About 300 lines each |
| Display and widget integration | Shared freshness helper in `packages/ui/src/` with tests, then one widget PR each in `W/<id>/` with component tests and catalogs | At the same dataset age, two configured thresholds produce different indicators. Test just below and at threshold, and assert dataset source and checked-at separately from record source and checked-at, cache age and validity. | 80–250 lines each |

For fixture-published datasets, Phase 08 stores dataset source and checked-at in versioned, producer-owned manifests under `packages/fixtures/<destination>/dataset-publications.json`, keyed by dataset within each destination. Producers update the entry when publishing or rechecking the fixture dataset and serve it even for empty results. 08-9 owns the build step that validates the manifests and bundles them as a
static import into the serving Worker, keyed by destination and dataset. Build
from a clean checkout and boot the resulting Worker bundle in local workerd.
Query seeded and empty datasets, verify destination isolation and assert the
response values against the checked-in manifests. Fail the build on missing
or invalid required entries. No database migration is needed for the manifests.
For remote publication, the owner deploys the Worker artifact containing the
updated manifests with recorded item 11 authorization and verifies its response
against the source revision. First deployment follows the bootstrap below and
includes this bundle once 08-9 lands. Each later manifest update ships through
the same approved Worker deployment path. Tide dataset provenance is read at
request time from the latest successful ingest for the configured destination
and station, including on unavailable days.

### Tide status prerequisite

**08-4a split (2026-12-19).** The 08-4a widget PR lands ahead of 08-4p and
08-8ci and does not wire the route. It renders the existing Tide response
unchanged: the curve with source, station, checked-at and validity; every
server unavailable reason with no values; an answer held past its validity
as unavailable-after; a local five-second deadline with retry. Until 08-4p
lands, a `provider_failed` reason or last-good time can still come from
another station of the same source on the server, so the two-station
isolation evidence stays with 08-4p. Route wiring (API base, loader in the
generated stub) and the screen-PR compose and exclusion obligations move to
08-10f and 08-2j, and must not ship before 08-4p's HTTP change. 08-8a replaces
the local deadline. 08-8w evidence needs 08-4p, 08-8ci and the wiring.

| PR | Files or surfaces | Test boundary |
| --- | --- | --- |
| 08-4p preparation | Unmounted station-aware query and ingest helpers with focused tests, plus separately reviewable cutover controls and runbook | Test maintenance controls against the legacy Worker in the local upgrade rehearsal. For a verified legacy target, prepare an independently deployable legacy Worker revision with these controls before migration. |
| 08-4p storage and ingest | `packages/db/drizzle/`, `packages/db/src/schema/transport.ts`, `packages/db/src/repository.ts`, `API/ingest/job.ts`, `apps/api/test/ingest-job.test.ts` and repository/shared parity tests | Migrate the status key, wire station-keyed reads and both writers together, and require the dispatched `stationId` at both failure call sites. Run red-first two-station replay on node:sqlite and workerd D1 with tenant isolation and a writer retry. Drive invalid provider output and a failed request through the job and check the other station is untouched. Run job tests and workspace typecheck. |
| 08-4p HTTP | `API/routes/v1/tides.ts`, `API/tides.ts` and `apps/api/test/tides-route.test.ts` | Match the selected observation’s source and station in diagnostics. With no known station, report generic unavailability. Verify that status and last-good time cannot cross stations. Target 120–250 lines. |

Budget each preparation PR at about 300 lines and stage unmounted helpers and
focused tests ahead of activation as needed. Review storage/ingest and HTTP in
a bounded stack and land the active changes together in one compatible
revision. Preserve tide observations and discard legacy derived status whose
station is ambiguous.

**Choose the rollout path from the target inventory.** Phase 07 excluded
Wrangler configuration, deploys and cloud resources ([Phase 07 intent](../phase-07-api/intent.md#L87)).
Staging resources and deployment are pending in [human-todo.md](../../human-todo.md#L120).
Record the target Worker revision and D1 binding, migration ledger and actual
Tide status key before selecting a path. Stop if the target state is unknown
or a deployed revision and schema do not match.

**First deployment on fresh D1.** 08-4p owns the bootstrap runbook and local
rehearsal. With an empty local workerd D1, apply the complete migration chain,
verify the station-aware schema, seed approved public fixtures and boot the
matching Worker. Prove the Tide route and both ingest write paths work on that
pair. For remote bootstrap, the owner records approval for Wrangler
configuration, target D1 and Worker provisioning and deployment (item 11),
credentials if needed (item 2) and any production writes (item 1). The owner
applies the chain to the verified empty binding, verifies the schema and
migration ledger, and seeds the required destination row and approved public
smoke fixtures on that binding under recorded owner authorization. The owner
deploys the matching Worker with public Tide reads and scheduled ingest gated.
Run the same smoke checks before enabling either.
On failure, keep Tide gated and repair or redeploy a compatible revision
against the verified schema. There is no legacy rollback target.

**Upgrade of a verified legacy deployment.** Use the following pause, drain
and rollback sequence only after confirming the serving Worker uses the
source-keyed status reader and writers and its bound D1 has the legacy unique
key (`packages/db/src/repository.ts:609`, `packages/db/src/repository.ts:694`,
`packages/db/src/repository.ts:728`).
Before a remote change, the owner activates maintenance controls that return a
retryable 503 on the existing Tide route and stop scheduled or manually
triggered Tide ingest before it touches D1. Confirm the pause and drain
in-flight Tide requests and jobs on every serving Worker version. With those
paths paused, the owner applies the migration, deploys the matching Worker and
checks the active schema and Worker revision. Resume only after gated smoke
checks prove the existing Tide response and both ingest write paths on the
matching pair through an owner-controlled smoke path that leaves public reads
and scheduled ingest paused. Enable the new widget after that evidence is
recorded.

For rollback, pause and drain again before changing either component. Use a
reviewed compensating migration that restores the legacy unique key and
preserves observations. Clear the derived status cache on rollback so
station-scoped success or failure is never folded ambiguously into a
source-only row. Deploy the paused legacy-compatible Worker, confirm the
matching pair, and smoke-check the existing route and both write paths before
resuming. Verify that the legacy reader and configured ingest targets are
safe with retained observation history. If any step fails or legacy station
selection would be ambiguous, keep the affected paths paused until a safe
matching pair passes the checks. Rehearse upgrade and rollback on local workerd D1 with
a pre-cutover dataset. Prove reads return maintenance and ingest performs no DB
writes during mismatch, then prove reads, successful ingest and failure
recording work after each transition. Verify observation history survives and
record the expected diagnostics while legacy status repopulates. The owner
executes remote Tide rollout and rollback and remote trail migrations after
local evidence and recorded authorization under approval-list items 1 and 11
and D-27.

### Screen evidence units

Each row below owns three evidence PRs before 08-8b, after the listed dependencies. Every row needs its 08-9 rendering unit and 08-8ci. Its Android PR also needs 08-8m. Extend the stories and focused failure cases already
present from the screen PRs. Add only that widget's remaining stories (`W/<id>/src/*.stories.tsx`,
80–180 lines), web journeys (`apps/app/e2e/phase08-<id>.spec.ts`, 100–250
lines), and Android flows (`.maestro/phase08-<id>*.yaml`, 80–240 lines).
The plan renames the phase page’s proposed `.maestro/places.yaml` and `.maestro/transport.yaml` to `.maestro/phase08-places*.yaml` and `.maestro/phase08-transport*.yaml`. Split list/detail flows if they exceed budget. Use 08-8ci on web and 08-8m on Android with shared fixtures.
Android flows depend on 08-8m and carry pending status until an approved
nightly or release-candidate run covers the screen. Stories cover loading, success, empty, unavailable,
error/retry, offline and stale as applicable. Each platform flow seeds and
reopens each listed screen offline, checks usable cached content plus stale
label and original fetched/checked timestamps, and proves cold offline or
expired states where applicable. For each data screen prove slow/unreachable
error and retry under five seconds and successful recovery. Surfaces with
no feed or tiles use their explicit unavailable state.

| Unit | Widget | Additional dependencies | Screen assertions on web and Android |
| --- | --- | --- | --- |
| 08-8p | Places | 08-6p | Directory, detail and map/fallback actions; swipe gallery, share localized public URL, open device maps; verify marker selection in interactive mode or fallback place actions in static-image mode, according to S6; cached API-only place detail retains provenance |
| 08-8t | Transport | 08-6t | Next card, schedule list and route detail; correct destination weekday, no Sunday service, stale schedules labeled, expired next suppressed |
| 08-8w | Tides | 08-6w | Curve and weather card; source and validity visible, device-date/fixture-clock expiry shows unavailable-after date, unavailable weather preserved |
| 08-8s | Local services | 08-6s | Directory; moto-taxi list, no login prompt, cached provenance and intercepted synthetic call intent |
| 08-8r | Trails | 08-7b, 08-10 Serra proof | List and detail; synthetic GPX-derived geometry and elevation survive tile loss, Serra transport/tides URLs return branded 404 with 08-10 |
| 08-8g | Guides | 08-7d | Directory; cached synthetic label and record provenance |

08-8b requires 08-8k and all six evidence units and their reports, including the 08-10 Serra proof linked by 08-8r, plus the owner-approved RC real-device smoke result for the local-services call. Reuse shared launch
and assertion helpers from 08-8ci and 08-8m and cap the aggregation PR at 150 lines.

### Provider and handoff evidence

08-1e compares tide and weather candidates separately. The worksheet audit
requires primary-source terms and pricing links with access dates, coverage,
attribution, redistribution and caching terms, quota and rate limits. State
expected ingest cadence, destinations and calls per month. Calculate a bounded
pilot call cost where terms and prices permit. For missing quotes or unclear
terms, record the explicit unknown, what is missing and who follows up.
Include the OCA license disposition and the manual provenance-stamped
alternative. Attach the worksheet even when the shipping decision is unavailable.
08-1a separately prices hosted tiles and PMTiles on R2 against the D-08 ceiling.
08-1d records the chosen provider and the tile endpoints for production web,
production native and supported offline packs. Reject any path that uses
`tile.openstreetmap.org` directly, per [SPEC.md](../../../SPEC.md#8-api-principles).
For hosted tiles, record the provider’s terms for the intended use and link
the privacy notice text disclosing that tile requests reveal the visitor’s IP
address to the tile host, per the [approval list](../../security/APPROVAL-LIST.md#privacy-baseline-lgpd).

08-11 owns the **Phase 09 handoff checklist** after 08-1e, 08-8b and 08-10.
Require the provider worksheet, source/manual/unavailable disposition,
D-05 tile disposition and D-05/D-10 evidence links while preserving their
recorded statuses. Link the fixture/schema parity runs, editorial-field
checks, composed thresholds, all six exclusion sentinels, and each vertical's
stories, traces and failure output. Record pending iOS evidence and preview
or owner sign-off with the exact blocker. Include the phase prompt, last merged
PR per widget series and restart commands for compose and the fast gate.
For each widget index its README (contract, config, stories and offline policy),
`docs/widgets/` page and destination onboarding. Include the trails precedent.

### Checks shared across units

- **08-0 prerequisite and fast-gate audit:** Link evidence for each Phase 02–07 prerequisite. Run types, lint, unit and contract tests, boundary rules and six-locale key parity. Prove forbidden imports, arbitrary URL reads, visitor write operations and missing locale keys fail. Use the Phase 05 quarantine protocol for flaky stories or visual checks.
- **08-8b route and platform ledger:** Inventory routes from composed manifests, record both destination previews and manual QA results, and match each route to its component and platform reports. Include positive and negative cases for every widget. Link Playwright traces/screenshots, Maestro recordings, story exports and no-JS metadata evidence. If 04b provides iOS, collect the same required surface checks there. For unavailable builds or previews, record pending status with the blocker. Prove missing required evidence or a skipped case fails aggregation.
- **08-9 editorial projection check:** In per-resource producer and rendering PRs, validate and render public source, checked-at, license and correction contact wherever supplied. Test allowed fields through API, UI and cached snapshots, including static Places HTML, and verify private contact fields stay out. Use approved public or synthetic correction contacts for this phase.
- **08-10f API flag reconciliation:** Replace the production fixture provider with a typed call to `GET /v1/destinations/:slug` using the merged client. Test flagship against distinct responses from the fixture-backed API. Flip a flag for a compiled, allowed widget and assert the navigation and direct-route change. Switch to Serra with API flags enabling tides and assert the request uses Serra, tides stays out of navigation and its direct route returns the branded 404. Delay a Cotijuba response past the switch and prove it cannot change Serra visibility. Assert the actual requests and response-driven UI so the old fixture provider fails. Cover query override, persisted selection and fail-closed behavior on a missing or failed response. Keep the native picker deferred to Phase 10.
- **08-10 compose and rollback check:** Update both destination manifests and regenerate route stubs and registry through compose. Capture isolated source-mapped exports, sentinel/route checks and red sabotage output for tides in Serra. Retain Atlas module evidence under existing secret-artifact handling. Recompose after removing a widget and check its route and sentinel disappear. Exercise visibility-only rollback and strict older-client API compatibility.

## Order of work

1. Confirm the 08-0 prerequisites and run the D-26/D-27 baseline audit below. Verify native and preview availability separately. Use the merged Phase 07 client and tenant contracts.
2. Land 08-0, then 08-8a and 08-8ci before widget implementation. Run 08-1a and 08-1e before map-dependent units. After both reports, land 08-1d, then both selected-mode adapters before 08-2c and 08-7b. Non-map work such as 08-3a, 08-4p, 08-5a and 08-7p can proceed after its listed gates. At implementation kickoff, add the Android activation decision and covering run to `docs/human-todo.md` as blockers for 08-8b, 08-11 and phase exit. On the independent Android track, run 08-8n with recorded owner authorization and complete activation before 08-8m and 08-8k. 08-8m also needs 08-8ci.
3. Follow the unit table for parallel read, screen and snapshot work. Land 08-2j and 08-2m before the 08-2e route and verifier switch, the compatible 08-4p storage/HTTP changes before 08-4a route wiring (the unwired 08-4a widget may land first, as described under the tide status prerequisite) and trail storage before 08-7a. Complete the snapshot and 08-9 rendering dependencies in the screen evidence table.
4. After 08-10f and the widget units listed for 08-10, land 08-10 and capture the Serra exclusion proof before completing 08-8r. Aggregate all six reports, 08-8k and the RC real-device call smoke result in 08-8b. Complete 08-11 after 08-1e, 08-8b and 08-10. Attach local preview evidence and record pending authorization for any deployed preview.
5. On each implementation PR supply the story matrix, red and green output, contract/config/offline README updates and applicable profile evidence. D-24 requires fresh independent senior approvals at the exact head, green CI against current main, CLEAN merge state and no unresolved threads. HARD PRs run the required review cycle. D-25 lifts only the named condition for an eligible item. No test or gate is weakened to obtain a green result.

## Tests that prove each exit criterion

| Exit criterion | Evidence required |
| --- | --- |
| All five verticals across six widgets usable on web and Android with stories, tests and docs | Two web profiles and flagship Android Playwright/Maestro journeys, Storybook state matrix, README links, and fixture provenance. Exercise search/detail/photos/share/maps, next boat and route detail, tide curve and unavailable weather, intercepted call intent, Serra trail/elevation and guides. iOS journeys when 04b provides the route. |
| Weather disposition | Record the owner’s explicit acceptance of the unavailable-only weather card at phase acceptance. Link the 08-8w evidence and 08-1e provider worksheet. |
| Local-services real-device call | In the owner-approved RC smoke, complete a controlled `tel:` call from the directory on a physical Android device to the approved test destination. Record the connected call in the 08-8b ledger. |
| S6 closed | Android and iOS dev-build offline-region evidence, or decision record and static-map/deep-link fallback journeys. |
| Map provider and privacy | Link the 08-1d decision. For 08-1b/c, record the effective tile endpoints from production styles and adapter configuration for web and native and from supported offline-pack configuration. Attach request host evidence from production-mode map loads and supported offline-pack downloads to verify that none uses `tile.openstreetmap.org` directly. For hosted tiles, link and quote the deployed privacy notice disclosing that tile requests reveal the visitor’s IP address to the tile host. If the static fallback is selected, document which tile request checks are inapplicable. |
| No fabricated or misleading data | Truncated/expired tide series shows unavailable with no curve. No service today shows explicit empty state, with any next-service date separately labeled. Corrupt or missing source stays unavailable. |
| Next departure correct | Server property/edge tests at 21:00 local and destination date rollover, weekday masks, inclusive validity and exception boundaries. Widget tests assert the supplied local date/time and expiry display. |
| Offline after first visit | Run 08-8p/t/w/s/r/g in Chromium offline and Android airplane mode after successful seed. Require evidence per listed screen, including stale labels, original timestamps, expiry suppression and usable cold-offline states. |
| Deliberate failure under five seconds | Record the 08-8ci web placeholder proof and the 08-8m dedicated Android fixture-screen proof, each screen PR’s focused web assertion and each screen’s Android assertion from an approved cadence run. Force unreachable/slow API on data screens, assert visible error and retry before the deadline and recovery after retry. Inject one endpoint 5xx and prove adjacent widgets work. Record red gate run and normal green run IDs and logs. |
| Three-profile exclusion | Compose/export per profile with manifests, routes, sentinels and source-map checks. Direct excluded URLs show branded 404 in destination builds. Use the 08-10f API-driven flagship switch test and 08-10 Serra branded 404 proof linked from 08-8r before aggregation. Prove deliberate sentinel sabotage fails. |
| Provenance visible | 08-9 asserts dataset and record source and checked-at separately, including an empty dataset and distinct next-departure and route-detail fixture timestamps. Assert validity and cache time separately. Verify composed thresholds drive different stale outcomes. Missing or corrupt provenance yields an explicit unavailable state. |
| No third-party client key | 08-0 scans web exports and source maps. 08-8k scans packaged Android bundles and assets and any applicable iOS candidate. Require red synthetic inlining and green clean artifact evidence. Audit server-side provider access and quote redacted reports. |
| Six locales | Existing key parity plus compose tests, plural and interpolation checks, and stories showing visible editorial fallback markers. |
| D-05 evidence | 08-1a links the S6 artifact from D-05 and verifies the linked worksheet covers pilot requests/bytes, free quota and measured or bounded tile cost, including the selected fallback cost when used. Unknown prices stay unknown. Preserve the decision status. |

## Risks and the riskiest step

- S6 may fail on native New Architecture or with permitted offline tiles. Use the approved pilot map constraints and record the static fallback before map-dependent acceptance. Production and offline packs must never use `tile.openstreetmap.org` directly.
- Cache isolation and expiry are visitor-facing correctness issues. Test tenant switches, version rollover and stale time-sensitive responses. HTML/shell caching must preserve existing isolation headers. Web SQLite stays out of this phase.
- Weather ingestion and some public reads are absent from the merged operations. Use labeled fixture evidence and an explicit weather disposition. If live weather is accepted into scope, plan separate bounded schema/ingestion, read-contract and rendering units with red-first tests and approvals.
- Approval or build blockers may leave Android, previews or visual sign-off pending. Keep the evidence requirements visible and record the blocker rather than interpreting a local check as phase acceptance.
- Roll back a widget via manifest removal and recomposition. A runtime flag only hides a compiled widget. Keep additive public contracts compatible with earlier clients and invalidate unsafe snapshot versions explicitly.

## Rejected options

- Fresh-looking tide fallback from expired data, client next-boat calculations or arbitrary provider requests from widgets.
- Runtime visibility as proof of export exclusion, and parallel place implementations that drift at the existing public URL.
- Caching editor responses, storing visitor location or telemetry, web SQLite, copying legacy contacts/media and bundling unapproved tile or tide datasets.

## Human items

- Record the Android prototype-or-defer decision. Authorize the recommended
  $0 runner build, or choose the EAS binary route (`EXPO_TOKEN` and the
  project link exist). Agree the S13 acceptance criterion and cadence, record
  activation after reviewing the measurement, and approve the RC real-device
  smoke list. Include a controlled `tel:` call from the local-services directory on
  a physical Android device using a QA-only fixture with a designated test line
  approved by the owner. Confirm the receiving line answers, record connection
  in 08-8b with the RC build and device identified, and omit the number from the
  evidence. Until activation and a covering run, Android stays pending.

- Obtain recorded owner authorization for staging or production deploys and cloud resources, including Workers, D1, R2, Access, backups or provider account linkage (items 2, 3, 5 and 11 as applicable). Production writes/migrations, tenant/auth changes, store publication, DNS, legacy production actions and repository visibility changes remain owner actions under items 1, 3, 4, 6, 8 and 10.
- Owner approval is required for real provider keys, paid APIs or tiles, payment-method services and native build spend beyond free-tier limits (items 2 and 5). Keep key values server-side in environment variables.
- The owner accepts new visual baselines and records unresolved visual judgment. D-25 does not grant visual approval. Under D-24 precedence, the runtime-dependency approval rule at phase line 239 can also be satisfied by a qualifying D-25(b) review with every other D-24 condition in force. Governance edits and check/test changes follow D-24 and items 7, 9 and 12.
- Escalate any telemetry or personal-data collection (item 13). Real natural-person contacts require consent provenance and an unpublish, rebuild and cache-purge path under the approval list. Defer them to Phase 09. Record unresolved owner items in `docs/human-todo.md` during implementation.

## Source record

Phase scope and demo use `planning/src/phases/phase-08.md`, `docs/roadmap.md` and `SPEC.md`. Governance uses `planning/decisions.md`, `AGENTS.md` and `docs/security/APPROVAL-LIST.md`. Packet shape follows `docs/features/_template/` and `docs/features/phase-07-api/{intent,spec,plan}.md`. The Phase 06 branch and merged implementation baselines are identified in [spec.md](spec.md).

## phase-08.md line → unit → evidence

Line numbers refer to [the phase requirements](../../../planning/src/phases/phase-08.md).
Ranges group adjacent requirements with shared evidence. The 08-8b ledger
checks the individual surfaces within each group.

| phase-08.md line | Unit | Named test or evidence check |
| --- | --- | --- |
| 4, 8–10, 15–30, 34 | 08-0, 08-8b, 08-11 | Prerequisite and fast-gate audit, reviewer route and platform ledger, vertical README/story/preview/run index |
| 40–46 | 08-3a, 08-4a, 08-6a/b/c, 08-7a–d, 08-8a/b, 08-9 | Destination time check, tide cutoff, offline navigation, Serra isolation, five-second AsyncState and provenance checks |
| 52–59 | 08-0, 08-1a/e, 08-2 through 08-7, 08-8k, 08-10 | Mounted operation parity, S6 and tile worksheet, provider terms audit, packaged-key proof, profile compose |
| 65 | 08-1a/d/b/c/e | S6 offline region or fallback, map adapter tests, tile endpoint and privacy notice evidence, D-05 tile worksheet and upstream comparison |
| 66, 83 | 08-2p/g/s/h/i/a/b/j/m/e/c, 08-8p | Inventory exhaustion, gallery asset serving and opt-in, clean fixture export with emitted-image fetch and decode, both inventory-fed S1 verifiers reject a missing API-only detail, D-14 S1 page counts and pre-cutover/cutover export timings, six-locale no-JS metadata and Places journey |
| 114 | 08-2a | Typed category and on-device search tests, two-destination snapshot sizes and device timing record before any server-side search proposal |
| 67, 84, 115 | 08-3a/b, 08-8t | Schedule contract, server weekday/validity/exception tests, next/list/detail journey |
| 68, 85, 89, 116 | 08-4p/a/b, 08-8w | Two-station ingest parity, fresh-schema bootstrap rehearsal and verified legacy cutover and rollback rehearsal, cutoff/expiry tests, unavailable weather journey and explicit owner acceptance |
| 69, 86, 117 | 08-5a/b, 08-8s | Consent-safe projection, no contact action when unpublished, intercepted intent and no login |
| 70, 107 | 08-6a/b/c/p/t/w/s, 08-7b/d | Snapshot isolation/expiry, cache policy, warm/cold offline and process restart |
| 71, 87, 118 | 08-7p/a/b/c/d, 08-8r/g | Migration round-trip, Serra publication allowlist, synthetic GPX/elevation and offline guides/trails |
| 72 | 08-8a/ci/n/m/b | Shared state tests, web red-first gate, Android S13 and dedicated screen red/green reports |
| 73 | 08-9 | Dataset/record provenance, manifest threshold compose and stale edge checks |
| 74 | Widget cutover units, 08-10f, 08-10 | Same-unit sentinel and route inputs, three-profile source maps, API-driven flagship visibility and Serra branded 404 |
| 75, 77 | 08-1a/d, 08-10, 08-11 | Recorded S6 fallback, compose rollback drill and widget/onboarding doc audit |
| 93–110, 120–122 | 08-0, 08-1a/d/b/c, 08-3a, 08-4a/b, 08-6b/c, 08-8b/k, 08-11 | Boundary/operation tests, platform adapters, tile-provider decision and acceptance evidence for the direct OSM host prohibition and visitor IP disclosure, IANA/UTC check, public cache and intent evidence, packaged-key proof, decision link/status audit |
| 126–129 | 08-1a/d/b/c, widget read and screen units above, 08-8p/t/w/s/r/g, 08-10/11 | S6 report, six widget packages with stories, Vitest and READMEs, fixture conformance, manifests and regenerated stubs |
| 130 | 08-8p/t/w/s/r/g, 08-8b, 08-10 | Playwright offline/error and renamed Places/Transport Maestro flow reports, six sentinels |
| 131–133 | 08-0, 08-1a/e, 08-8b, 08-11 | Docs verifier, locale parity and visible editorial flags, tile and provider worksheets |
| 137–141 | 08-2g/i, 08-3a, 08-4a, 08-5a, 08-7a/c | Fixture conformance including rights, checked-in gallery asset references resolved to public HTTPS, 08-2g privacy gate output, API shape, edge cases, provenance and distinct Serra fixtures |
| 145–150 | Every widget PR, 08-0, 08-8ci, 08-10 | Fast-gate output, stories, three profile checks, touched-screen failure run, README updates and six locale catalogs/flags |
| 154–156 | 08-8p/b, 08-2e | Preview and QA ledger, Places search/filter/gallery/share/maps journey, no-JS OG metadata |
| 157–158 | 08-8t/w | Weekday/no-service journey, tide validity and device-date expiry |
| 159 | 08-8s, 08-8b owner RC smoke | Login-free moto-taxi directory, intercepted emulator intent and completed physical-device call to the owner-approved test destination |
| 160–162 | 08-8p/t/w/s/r/g, 08-8b, 08-10 | Warm offline and bounded failure/retry, Serra GPX/guides and 08-10 excluded-route 404 linked by 08-8r before 08-8b |
| 166–173 | 08-8p/t/w/s/r/g, 08-8b, 08-2e | Platform ledger including conditional iOS, traces/screenshots, recordings, story exports and no-JS OG |
| 179–184 | 08-8a/ci/m/b, 08-8p/t/w/s/r/g, 08-9 | Retry deadline, isolated 5xx, editor-hint empty state, stale fetched-at, offline banner and expired tide |
| 192–199 | 08-10, 08-3a, 08-2e, 08-8ci/m/p/t | Compose, source-mapped exports and restricted Atlas evidence, schedule properties, no-JS/offline browser and Android journeys |
| 201, 205–208 | 08-8ci/m, 08-8p/t/w/s/r/g, 08-8b, 08-10 | Positive/negative report pairs, unreachable API, truncated tide, offline browser and red Serra sabotage |
| 212, 214–218 | 08-8b, 08-1a/d/b/c, 08-3a/b, 08-4a/b, 08-6a/b/c, 08-8p/t/w/s/r/g | Linked acceptance ledger, S6 closure, no fabricated tide or boat results, 21:00 local properties and warm offline |
| 219–224 | 08-8b, 08-10, 08-9, 08-0, 08-8k, 08-1a | Complete failure reports, three-profile isolation, provenance, web and packaged client key checks, six locales and D-05 tile cost |
| 226, 232–242 | 08-1a/d/e, 08-4b, 08-8n/b/k, 08-9/10/11 | Progression gate audit, budget and terms worksheets, S13 minutes, approval records, fixture scope and S9/freshness checks |
| 243–245 | 08-10, 08-11 | Compose and rollback check, strict-client compatibility and restart checklist |
| 251–257 | 08-11 with 08-1a/e, 08-8b, 08-9/10 | Phase 09 checklist covering fixture/API parity, editorial fields, tuned thresholds, tile and upstream dispositions, deferred iOS, six sentinels, decision links and vertical PR evidence |
