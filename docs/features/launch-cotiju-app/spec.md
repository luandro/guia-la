# Spec: small public launch on cotiju.app

- **Intent:** [intent.md](intent.md)

## Requirements

1. **One Worker.** It serves the static export and `/v1/*` at one address, with one D1 database. Only `/v1/*` runs code, because Cloudflare serves site files free and without a limit.
2. **Same everywhere.** The local run, the test site and the live site use the same generated settings, migrations and content load. They differ in name, database and domain.
3. **Content file.** Places, boat times and moto-taxi stands come from one private JSON file (`packages/contracts/src/checked-content.ts`). Each entry carries its source, a link, the check date and its terms. A phone number also needs the record of its owner's consent: when, noted by which role, and for what. The file is that record, and the database holds only that there is one. The file never enters git.
4. **Made-up content stays labelled.** A sample file says `sample: true`, and no row is written for the live site from one. Every site but the live one is kept out of search results.
5. **Loading replaces.** The file is the whole truth at launch. A load refuses to run once editors have worked in the database.
6. **Tides** come from one published table, the Brazilian Navy's for Ilha do Mosqueiro, 2027 (`tools/launch/tides/`). The owner chose it on 2026-12-26, because no 2027 table exists for Cotijuba. The site shows its highs and lows as printed, with nothing drawn between them, says that they hold for Mosqueiro and that the tide on the island differs, and links the table and its license. Outside 2027 the API says that tides are unavailable. The Worker gets no cron trigger, because the scheduled import still reads a made-up source (`apps/api/src/scheduled.ts`).
7. **No request logs.** They would hold visitor IP addresses.
8. **The owner's commands ask first.** Each names the account and what it will change, and going back also names what is online now. Nothing changes before a typed `yes`. Each launch ends by checking the site from outside.
9. **Going back restores code and data together.** Every launch writes the database's Time Travel bookmark from just before its load into the version's message, so `pnpm launch:back` can return both. Migrations are part of the database, so they go back too.
10. **One file, both sides.** The build turns the content file into files in the shape of the app's fixtures, and Metro takes them in the fixtures' place, so the pages and the API show the same places. A site built from content is refused if a fixture id is anywhere in it.
11. **Checked and made-up never mix.** A fixture carries a fixture id; a checked place carries its source, link and terms, which its page shows. The app's loader refuses a destination that holds both.
12. **Photos** are files of the site at `/photos/<file>`, at most two for each place, each with its credit, terms, text for people who can't see it, and the day its author agreed in writing. That day stays in the content file.
13. **Old addresses.** Every route of the old app leads to the closest page. The redirects are 302, because a browser keeps a 301 for good and the old site must be able to come back.
14. **Old saved copies.** The old app's service worker keeps serving its saved copy. The new site's offline worker (`tools/offline/sw.js`) is at the same address, `/sw.js`, so it takes that one's place: it deletes every cache whose name doesn't start with `guia-` and reloads the open pages of the old app.
15. **Privacy and corrections.** Every list, place and home page links to `/<locale>/privacy`, which says in plain words what the site collects, who else sees a visit, and how to have something corrected or removed. The site's `contact` comes from the content file. A place's page also offers an email that already names the place. The words are a promise in the owner's name, so the owner approves each change to them.
16. **A warning when the site is down.** `tools/site-check/` opens the list of places, one place and the API, and fails only when a problem outlasts three tries. A free GitHub schedule runs it twice an hour and emails the owner. The owner adds the workflow file, after the domain change.
17. **Offline.** The offline worker is written last, from the files that go online, so it names the photos and none of the pages left out. The guide's text saves itself on the first visit. The map and the photos are saved when a visitor asks.

## Limits that apply

| Limit on the free plan | Value |
|---|---|
| API requests | 100,000 a day |
| Processing per API request | 10 ms, with some room for occasional overruns |
| Files in one version of the site | 20,000, of 25 MiB at most each |

Source: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/). A small set of photos can ship as site files under them, without R2.

## Processing time, measured 2026-12-25

`pnpm launch:measure` in workerd on one core of a 2.30 GHz Xeon, 400 requests per route. The numbers include the local HTTP server and the database engine, so they are an upper bound for that computer. Cloudflare's machines differ.

| Route | Usual request | First request of a fresh Worker (median of 8) |
|---|---|---|
| No database | 1.3 ms | 11 ms |
| Next boats | 5.0 ms | 30 ms (40 ms before time zones loaded at start-up) |
| Boat timetable | 5.4 ms | 31 ms (42 ms before) |
| Moto-taxi list | 6.0 ms | 31 ms |
| Places list | 5.3 ms | 36 ms |
| One place | 5.0 ms | 29 ms |
| Tides, none loaded | 10.4 ms | 44 ms |

A day from the tide table costs what the empty answer costs: 11.4 ms beside 11.9 ms, measured together on 2026-12-26 on a slower computer (2.10 GHz), where next boats took 7 ms.

Usual requests fit, except tides, which sit at the limit. The first request of a fresh Worker does not fit on this computer. How often Cloudflare starts a fresh one for a small site, and whether its room for overruns covers that, was not measured: the test site has to show it.

- **i18n:** `places.source` and `privacy.*` in the six catalogs. A source's name and terms are shown as written in the content file.
- **Flags:** a small launch comes before the Phase 09 pilot and Phase 10, which `docs/roadmap.md` does not have yet.
