# Plan: weather for Cotijuba

- **Files that change:**
  - **Docs:** `planning/decisions.md` (D-32 approved),
    `docs/adr/ADR-0034-d32-weather-source.md`, `docs/adr/README.md`,
    `docs/spikes/08-upstream-providers.md`, `docs/human-todo.md` (item 18
    ticked; no separate weather card acceptance is needed),
    `docs/runbooks/launch.md`, this feature folder, and the links from
    `docs/features/cotiju-design/{spec,plan}.md`.
  - **Contracts and client:** new `packages/contracts/src/weather.ts` (schema
    and params), export from `packages/contracts/src/index.ts`, operation in
    `packages/contracts/src/operations.ts`, OpenAPI output in
    `packages/contracts/src/openapi.ts`, generated client files in
    `packages/api-client/src/`.
  - **Database and ingest:** new D1 migration under `packages/db/drizzle/`
    (next number after `0004`), schema under `packages/db/src/schema/` and
    repository read/write in `packages/db/src/`, new weather adapter/job
    files under `apps/api/src/ingest/` (provider interface, Open-Meteo adapter,
    validation, retry/job, D1 store), touching `apps/api/src/scheduled.ts`.
  - **API:** new route handler `apps/api/src/routes/v1/weather.ts` over the
    pure `apps/api/src/weather.ts`, wired in `apps/api/src/app.ts` and
    `apps/api/src/route-table.ts`; the launch check and measurement ask it too
    (`tools/launch/{check-site,measure}.ts`), and the local browser tests get a
    labelled made-up forecast (`tools/local-api/synthetic-seed.ts`).
  - **Launch worker:** `tools/launch/activation.ts` (whether the weather is
    on; new), `tools/launch/worker-config.ts` (weather-only cron),
    `tools/launch/launch.test.ts` (replace the no-cron test), and any launch
    build/config test it affects.
  - **Pages and widget:** `apps/app/src/app/[locale]/weather.tsx` (new),
    `apps/app/src/app/[locale]/index.tsx` (header pill and home card),
    weather components/data helpers under `apps/app/src/`, weather icon
    assets drawn or licensed by us, six app catalogs under `apps/app/src/i18n/`,
    `packages/widgets/tides/src/weather-card.tsx` and its six catalogs/tests
    (replace "no source"), and `tools/launch/old-app.ts` for `/weather` and
    `/clima`.
  - **Offline:** `tools/offline/sw.js` kept without a weather cache entry, plus
    offline tests.
  - **Not changed:** `SPEC.md`, `AGENTS.md`, `docs/security/*`,
    `apps/app/package.json`, `apps/app/app.config.*`, `pnpm-lock.yaml` or any
    package manifest.

- **Order of work:** failing tests first, committed red before the code (D-15).
  1. **Weather adapter and validation (red):** recorded Open-Meteo answers,
     429, timeout, schema rejection, retry bound, high/low from Belem hourly
     values within 0.3 °C of daily fields, preceding-hour semantics
     (`17:00` = 16:00–17:00), Belem midnight and the 3-hour limit at its edges.
     Then the adapter, schema validation and `WeatherProvider` interface.
  2. **D1 storage and ingest job (red):** migration test that one last-good
     forecast per destination stores source and fetch time; failed attempt
     keeps the last good row and logs; next migration number passes the
     migration guard. Then the migration, repository methods and job reusing
     the tide retry/clock/timeout pattern.
  3. **Launch Worker cron (red):** replace the "starts no scheduled work" test
     with one proving the weather cron is present on test and live and that
     `handleScheduled` can never run the synthetic tide job on either; measure
     each scheduled run's CPU against the 10 ms free-plan limit and report the
     number. Then add the weather-only trigger in `worker-config.ts` and wire
     the scheduled entry.
     As built, after a review (2026-12-30): the cron and the setting the
     Worker entry checks come from one approval-controlled line,
     `weatherActivation` in `tools/launch/activation.ts`. It was `off` while
     D-32 was `proposed` (a test ties the two together). D-32 is approved
     (owner, 2026-12-30) and the line is now `WEATHER_JOB`, which enables the
     weather cron and names the job in the launch configuration. Enabling the
     configuration does not deploy or show weather: a site asks for a forecast
     only after the owner's next launch, and shows it after the first
     successful hourly run.
     - With the weather off, a test or live launch sets no cron (an empty
       list; since the launch uses `cf`, a cron an earlier launch left stays
       and is refused, see `docs/features/cf-launch/spec.md`), names no job in
       `SCHEDULED_JOBS`, and says `Weather: off` in its list.
     - With the weather on (the current setting), the test and live sites get
       the weather cron and `SCHEDULED_JOBS: "open-meteo"`, and the launch's
       list names Open-Meteo. The local site never gets either.
     - At the entry each job runs only where the var holds its own value.
       Anything else, the other job's value included, is refused before the
       database is touched, so a weather cron that outlived the weather being
       on asks for nothing and writes nothing. The tide job's value
       (`tide-fixture`) is set by no launch: only a developer's own setup and
       the tests hold it.
     - A weather run with a target in error (the database failed, or a
       failure could not be recorded) rejects after every target had its
       turn, so Cloudflare counts the run as failed. A provider failure that
       was recorded, and a forecast set aside as superseded, resolve.
     - `tools/launch/measure.ts` gives its own runtime the weather value so
       that the run can be measured; that runtime answers every request
       itself, so nothing leaves the computer.
  4. **Public weather endpoint (red):** route contract tests (strict
     envelope, available and unavailable shapes, no numbers when unavailable,
     >3 h unavailable and exactly 3 h valid, server-clock only), route-table,
     OpenAPI and generated-client checks. Then implement route, contract,
     OpenAPI and client.
  5. **Pages and texts (red):** home pill/card and weather page order in
     pt-BR and en, 320 px layout, unavailable state (home leaves weather out,
     weather page says why and retries), rain "likely" at 50% and not below,
     UV note from 3 up, no beach advice, preceding-hour labels, Belem time from
     the server, Open-Meteo link + CC BY 4.0 + rounding note, six locales.
     Then implement the app weather page, home changes, components, icons and
     strings.
  6. **Tides card, old addresses and offline (red):** tides card no longer
     says "no source"; `/weather` and `/clima` answer 302 to the new page;
     offline worker stores no weather copy and pages show unavailable offline.
     Then update the card, `old-app.ts` and offline tests.
     As built: the tides card holds no forecast and no state, only a title and
     a link; the host passes the page's address through `TidesScreen`. The
     offline worker already left the weather alone, so its test was green from
     the start and only a comment changed there. The story keeps its export
     name `WeatherUnavailable`, so the reference picture is replaced and not
     orphaned. The 320 px and offline browser tests answer the weather request
     themselves (`serveWeather` in `apps/app/e2e/support.ts`), because those
     runs have no API; `visitor-local-api.spec.ts` uses the real one.

- **Tests that prove it:** adapter with recorded answers, 429 and timeout,
  schema rejection, bounded retries; 3-hour limit at its edges; Belem midnight
  and day boundaries; high/low within 0.3 °C of daily fields in the check;
  preceding-hour computation; cron routing on test and live with synthetic
  tides impossible; measured scheduled CPU under 10 ms; route contract,
  route-table and OpenAPI/client generation; both pages in the unavailable
  state; home and weather in pt-BR and en at 320 px; all six locale catalogs;
  old-app redirects; offline worker no-saved-copy; i18n key check. Mobile
  screenshots in pt-BR and en (working and unavailable) belong in the PR
  evidence.

- **Risks and the riskiest step:** the riskiest step is the launch Worker cron
  change, because the current no-cron rule protects the site from made-up tide
  data; the replacement test must prove the weather cron runs and the
  synthetic tide job cannot run on test or live. Other risks: shared
  Cloudflare IP rate limits cause 429s, so bounded retries and last-good data
  must hold; the 3-hour limit and offline no-save rule must never show stale
  numbers; preceding-hour values are easy to mislabel as future hours;
  Open-Meteo's model mix and licences can change; the answering grid point is
  about 9.6 km away, so wording must not claim an on-island measurement; the
  10 ms free Workers CPU budget must be measured; adding a widget package
  would touch manifests/lockfile, so the page stays an app route.

- **CPU of the hourly run, measured 2026-12-29:** over 10 ms on the computer
  used, and **not shown to fit** on Cloudflare. `pnpm launch:measure
  "no database" "one place" "no job" "weather cron"` runs the launch bundle in
  workerd with the recorded Open-Meteo answer: 400 warm runs, and the first
  run of 8 fresh starts. One core of an AMD EPYC, Node 24.22.2, one pass:

  | Line | Warm, ms per run | First of a fresh start, median (worst) |
  |---|---|---|
  | Weather cron run | 35.1 | 286 (361) |
  | A cron that starts no job | 5.5 | 15 (30) |
  | Request without the database | 10.4 | 41 (122) |
  | Request for one place | 32.2 | 130 (266) |

  - Read these as rough. Eight passes that day gave 26 to 53 ms warm, and 212
    to 353 ms as the median of a fresh start, for the weather run.
  - It is an upper bound for this computer. Cloudflare charges a run only the
    time the CPU spends in the Worker, not its waiting on a network answer or a
    database query. The total here also holds the local server and the
    database engine, whose work Cloudflare does not charge to the run. How far
    that takes the weather run under 10 ms there is not known.
  - This computer is slow. The two request lines took 1.3 and 5.0 ms warm, and
    11 and 29 ms fresh, on the computer of 2026-12-25
    ([launch spec](../launch-cotiju-app/spec.md)). The gap between the two
    computers varied from 2 to 9 times between passes, too much to turn the
    weather figure into an estimate for another machine.
  - **After a review, same day, another computer** (Intel i7-8650U, 8 cores,
    Node 24.13.0, under load): the forecast was checked against the same schema
    in the job and again in `weather.store`. The job's check is gone; the store
    stays the one gate before the database, and the job turns its refusal into
    `invalid_output` as before. Five alternating passes gave a median of
    9.1 ms warm with both checks (6.8 to 10.7) and 5.6 ms with one (5.5 to
    8.1). A fresh start stayed far over 10 ms: medians of 43 to 87 ms.
  - The request for the forecast, `GET /v1/destinations/:slug/weather`, has the
    same limit for every request. The tool first timed it without a stored
    forecast, so the figures that stood here (7.6 to 10.9 ms warm, 46 to 80 ms
    fresh) described the short answer that there is none. It now stores one
    before it measures and stops if the answer holds none. Five passes on the
    same Intel i7-8650U laptop, Node 24.24.0, with the load average falling
    from 12 to 4 (`pnpm launch:measure "no database" weather "weather cron"`):

    | Line | Warm, ms per run | First of a fresh start, medians of the passes (worst) |
    |---|---|---|
    | Request for the forecast | 6.5 to 7.0 | 44 to 57 (63) |
    | Weather cron run | 5.9 to 6.1 | 45 to 47 (53) |
    | Request without the database | 2.3 to 2.5 | 10 to 16 (22) |

    The earlier review reported 14.0 ms for the request and 15.9 ms for the
    cron; how loaded its computer was is not recorded. All are upper bounds,
    and none shows that the route or the cron fits on Cloudflare.
  - The fresh start is the open risk: a job that runs once an hour may start
    fresh nearly every time. Only a deployment gives the real figure. The
    **Metrics** CPU time panel mixes visits and cron runs (P50/P90/P99 over all
    invocations, no filter by trigger), so after several quiet hours with no
    visits to the test site, read each run alone in a time range where
    **Invocations by type** shows exactly 1 invocation, from Cron Triggers, so
    that P50/P90/P99 are that run's own CPU time; compare it with the free 10 ms
    limit, not elapsed time or merely the absence of failures. Percentiles over
    several runs can hide one that went over; hold the live launch until each of
    several hourly runs read this way is within budget.

- **CPU on Cloudflare, and the cut (#305).** Read with `wrangler tail` on the
  test site, 2027-01-01 and 02:

  | Invocation | Before | Plain checks (bd21a4a8) |
  |---|---|---|
  | Hourly run, one reading each | 56 ms | 11 ms |
  | Request for the forecast, median (range) | 17 ms of 9 (6 to 49) | 14.5 ms of 14 (7 to 46) |

  - A profile of a fresh start showed what costs: the first use of the Zod
    schemas, then Drizzle's query building, then (requests only) Hono's app and
    router. So the forecast passes no schema any more. `readAnswer`
    (`open-meteo.ts`) and `readWeatherPayload` (`packages/db`) check the same
    rules in plain code, and `weather-cpu.test.ts` and `weather-read.test.ts`
    hold them to the schemas' verdicts. The route no longer checks its own
    answer against the contract; the tests do.
  - Both figures of the plain checks are still over 10 ms. `rehearse.ts` is the
    second cut: it runs one made-up request up to its second database read while
    the Worker starts. Cloudflare gives start-up a limit of its own, 1 second,
    and its docs don't say whether a request is charged for it too. One reading
    suggests not: the first request after three quiet hours, one without the
    database, used 5 ms. Its effect on Cloudflare is read after the launch of
    the head that holds it, and noted on pull request #307.
  - In workerd on one computer (i5-7260U, `pnpm launch:measure`), first use in
    a fresh start, before and after both cuts: weather request 46 and 28 ms,
    hourly run 43 and 29, places list 36 and 28, tides 49 and 40. The local
    database engine is in every figure. A busy computer adds up to half.
  - Not done: **Workers Cache** would answer repeated requests without running
    the Worker, but with it on, Cloudflare also counts every static file as a
    request, and the free plan has 100,000 a day. `/v1/meta/build` would have to
    stay out of any cache, because the app reads the present time from it.

- **Four next days just after midnight:** the page lists today and the next 5
  days, but between 00:00 in Belem and the run at 00:17 it has only 4 next
  days. The stored forecast is from 23:17 the day before, and 7 days from then
  end one day earlier; the last hour of the seventh day has no successor
  either, so that day is not whole and is left out. Seven days is the owner's
  maximum and an eighth would not fit it, so this stays as it is. If the 00:17
  run fails, it lasts until a later run succeeds or the forecast expires.

- **An answer that misses the present:** a forecast in the right shape may
  still lack the present hour or the sun of the present day, and then the page
  could show nothing from it. The job refuses it as `invalid_output`, by the
  rule the API answers with and in the destination's zone, so the last good
  forecast stays.

- **The code of an hour:** Open-Meteo documents `weather_code` as "Instant for
  clouds and fog, preceding hour for precipitation" (docs read 2026-12-29). So
  the hour from 16:00 takes the 17:00 entry's code when that is rain or a
  storm, and otherwise the sky of its own 16:00 entry.

- **The lint gate, needs the owner's recorded yes before merge:** the entry reads
  `env.SCHEDULED_JOBS`, and the lint rule `db-boundary/no-raw-db` let the
  entry read only `CF_PLAN` and `RATE_LIMITER` directly. One more name
  loosens a check (approval list item 7). The
  `SCHEDULED_JOBS` exception awaits owner approval.
  `SCHEDULED_JOBS` is now in `ENTRY_BINDINGS` in
  `tools/eslint-rules/db-boundary.mjs`, and that line is the whole change to
  the rule. Tests in `db-boundary.scheduled-jobs.test.ts` prove that a fixed read
  passes in the entry, that every write to it and every computed or aliased
  read is still flagged, that names that only look like it stay flagged, and
  that the same read is flagged in every other file under `apps/`.

- **Rejected options:** a new widget package for weather (needs `package.json`
  and lockfile changes and is not needed for `/<locale>/weather`); asking for
  daily high and low as two extra variables (12 variables would count as more
  than one call; derived from hourly and checked within 0.3 °C); requesting
  `ecmwf_ifs` alone (no UV), or picking `ukmo_seamless` (different model and
  CC BY-SA); MET Norway today (Open-Meteo's free terms fit while there are no
  ads or subscriptions; MET Norway stays the fallback); a daily refresh
  (cannot satisfy the 3-hour limit); saving a forecast offline; reading the
  phone clock or device timezone; exposing old forecast numbers when stale;
  phones calling Open-Meteo; a paid Open-Meteo plan without the owner.
