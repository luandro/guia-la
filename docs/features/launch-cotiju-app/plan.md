# Plan: small public launch on cotiju.app

| Unit | Files | Tests that prove it |
|---|---|---|
| L1 site and API together | `tools/launch/`, `packages/contracts/src/checked-content.ts`, `apps/api/src/boats.ts` (time zones at start-up) | Content rules; load into the real schema; the site and the API over HTTP under `wrangler dev` |
| L2 the owner's commands | `tools/launch/`, `docs/runbooks/launch.md` | Every command with the real Wrangler against a stand-in for Cloudflare; the closing check against the local site |
| L3 real places in the app | `packages/core`, `packages/contracts/src/checked-content.ts`, `apps/app/fixture-profile-resolver.cjs`, `apps/app/src/components/place-source.tsx`, `tools/launch/` | An export built from a content file shows its places and none of the fixtures |
| L4 old links and the old app's saved copy | `tools/launch/old-app.ts`, `tools/launch/site.ts`, `tools/launch/old-app-sw.js`, `apps/app/e2e/old-app-copy.spec.ts` | Every old address answers; a browser holding the old app gets the new site |
| L5 privacy page and corrections | `apps/app/src/app/[locale]/privacy.tsx`, `apps/app/src/components/site-links.tsx`, six catalogs, the contact in `packages/core` and `packages/contracts/src/checked-content.ts`, `tools/launch/`, `tools/a11y-check/` | Page per locale, with and without a contact; links from the home, list and place pages |
| L6 a warning when the site is down | `tools/site-check/`, a workflow the owner adds | A down site, a wrong page and a broken API each fail the check |
| L7 tides from a published table | `tools/launch/tides/`, `tools/launch/tide-table.ts`, `tools/launch/content-sql.ts`, `packages/contracts/src/tide-tables.ts` and `tides.ts`, `apps/api/src/tides.ts` and its route, `packages/widgets/tides/` with six catalogs | `tide-table.test.ts`: each of the 365 days, through the real schema and the API's own reading, equals the printed line. API tests: no age limit, credit, high or low. Widget tests: a list with its credit and no bars, taken down at midnight |

- **Order:** L1 and L2 are enough for a test site. L3 is needed before live content. L4 to L6 are needed before the domain changes. L7 needs L1. Its screen shows once the tides route reads the API (`docs/features/mvp-cotijuba`, M3), and it goes in before the first launch that has that screen, because an app built before L7 can't read a table answer.
- **Riskiest step:** the domain change. The old site stops showing at that point, so L4 comes first and the runbook says how to go back.
- **Risks of L7:** a wrong figure misleads someone who plans a trip, so every figure was read twice and is tested; the times hold for Mosqueiro, so the screen says that the tide differs here; the Navy could object, so one line takes the table out; the table ends with 2027.
- **Rejected:** two Workers or a separate API address, because the API sends no CORS headers and a browser could not read it. R2, because it needs a payment method. Committing the content file, because it is private until the owner publishes it.
