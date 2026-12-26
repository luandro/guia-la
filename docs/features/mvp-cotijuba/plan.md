# Plan: Cotijuba MVP

| Unit | Files | Tests that prove it |
|---|---|---|
| M1 hosts, API address, transport | `tools/compose/compose.mjs` and its test, `apps/app/app.config.ts`, `apps/app/src/config/env.ts`, `apps/app/src/data/api.ts`, `apps/app/src/hooks/use-api-read.ts`, `apps/app/src/widget-hosts/transport.tsx` | Compose output with and without a host; address validation; deadline, retry and late answers; transport host states |
| M2 local API and web E2E | `tools/local-api/`, E2E config and spec | Boats journey in Chromium against workerd |
| M3 tides and services hosts, links between screens | `apps/app/src/widget-hosts/`, `apps/app/src/lib/visible-widgets.ts`, `apps/app/src/components/back-to-places.tsx`, the places list; `apps/app/e2e/visitor-local-api.spec.ts`, `tools/ci-e2e/run-e2e.mjs` | Host states; links on the places list and back; the whole visit in English and Portuguese in Chromium against workerd, on every pull request; the tides screen with no series, the state at launch |
| M4 native proof | native E2E workflow, `.maestro/` | Maestro flow on the emulator and the simulator, with video |

- **Places:** the list and the place pages still read the content bundled with the app, not the API. Boats, tides and local services read the API.
- **Order:** M1 and M2 are independent. M3 needs M1, #160 and #161. M4 needs #129.
- **Risks:** The generated route changes for every widget, so exclusion checks run on each profile. A cold emulator can exceed the 5 s deadline on the first read; the flow uses retry, and the deadline stays.
- **Rejected:** Bundling computed departures in the app, because the device would then decide what "next" means (legacy #64). Hosting the API now, because it needs the owner.
