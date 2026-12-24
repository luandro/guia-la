# Plan: Cotijuba MVP

| Unit | Files | Tests that prove it |
|---|---|---|
| M1 hosts, API address, transport | `tools/compose/compose.mjs` and its test, `apps/app/app.config.ts`, `apps/app/src/config/env.ts`, `apps/app/src/data/api.ts`, `apps/app/src/hooks/use-api-read.ts`, `apps/app/src/widget-hosts/transport.tsx` | Compose output with and without a host; address validation; deadline, retry and late answers; transport host states |
| M2 local API and web E2E | `tools/local-api/`, E2E config and spec | Boats journey in Chromium against workerd |
| M3 tides and services hosts | `apps/app/src/widget-hosts/` | Host states; web E2E for both |
| M4 native proof | native E2E workflow, `.maestro/` | Maestro flow on the emulator and the simulator, with video |

- **Order:** M1 and M2 are independent. M3 needs M1, #160 and #161. M4 needs #129.
- **Risks:** The generated route changes for every widget, so exclusion checks run on each profile. A cold emulator can exceed the 5 s deadline on the first read; the flow uses retry, and the deadline stays.
- **Rejected:** Bundling computed departures in the app, because the device would then decide what "next" means (legacy #64). Hosting the API now, because it needs the owner.
