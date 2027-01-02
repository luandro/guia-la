# Spec: weather for Cotijuba

- **Intent:** [intent.md](intent.md)
- **Requirements:**
  1. **Source decision (D-32, approved).** Open-Meteo is the weather source
     while the guide has no ads and no subscriptions. The free API is for
     non-commercial use; sites with ads or subscriptions are commercial use.
     If the guide adds either, MET Norway is the fallback, after its terms and
     attribution are checked. D-32 is approved (owner, 2026-12-30). The launch
     configuration enables Open-Meteo for the test and live sites; a site asks
     for and shows live weather only after it is launched and the first hourly
     run stores a forecast.
  2. **Licence and credit.** Open-Meteo API data are CC BY 4.0. The
     temperature on the home map, the home card and the weather page each show
     a visible link to Open-Meteo beside the weather. The card and the page
     also link the CC BY 4.0 licence and say that the guide rounds the numbers. Underlying model
     licences are separate: today the default answer at -1.26, -48.56 equals
     `ecmwf_ifs` in all 168 hours for every variable except UV, which equals
     `gfs_seamless`; it differs from `ukmo_seamless`. So today the sources are
     ECMWF (CC BY) and NOAA. UK Met Office is CC BY-SA if it ever enters the
     mix; `ecmwf_ifs` alone has no UV, so the default model choice stays. When
     Open-Meteo changes its mix, repeat the probe and update the licence credit.
  3. **Point and grid distance.** Request one forecast at the fixed point
     -1.26, -48.56 in Cotijuba's timezone `America/Belem`. The answering grid
     point in the 2026-12-28 check is -1.3005, -48.4834, about 9.6 km away.
     The pages must not claim an on-island measurement.
  4. **One request, ten variables, one counted call.** Ask for at most 7 days
     and 10 variables per call: hourly `temperature_2m`, `apparent_temperature`,
     `relative_humidity_2m`, `wind_speed_10m`, `wind_direction_10m`,
     `weather_code`, `precipitation_probability`, `uv_index`; daily `sunrise`,
     `sunset`. Daily high and low are derived as the highest and lowest hourly
     temperature values of the Belem day, within 0.3 °C of the daily fields in
     the check. Asking for daily high and low as fields would make 12
     variables. Open-Meteo counts more than 10 variables or more than 2 weeks
     as multiple calls (15 variables over 2 weeks = 1.5); this request stays 1
     counted call. At hourly refresh that is 24 calls/day, 96/day with every
     retry (four total attempts per target, as tides).
  5. **Cost and limits.** US$0 on the free tier: 600 calls/minute, 5,000/hour,
     10,000/day and 300,000/month, applied by IP address and application. Other
     Cloudflare customers may share the IP, so 429 answers are normal. Paid
     plans exist, but the pricing page read on 2026-12-28 did not show their
     price; any paid plan is spending and needs the owner (D-08).
  6. **Server-only ingestion.** Fetch on the server only, about once an hour,
     behind a small weather adapter interface so the source can be replaced
     without touching pages. Phones never call Open-Meteo and send no visitor
     data to it. Check every answer, value by value, before storing it. Store
     the last good forecast per destination in D1 with its source and fetch
     time, through a new migration. On a timeout, a 429 or a bad answer, keep
     the last good forecast and log it. Only a timeout, a network error or a
     server error is retried, at most as the tide ingest does; a 429 or an
     invalid answer ends the run (D-32).
  7. **Launch Worker cron.** The launch Worker has no cron today because the
     API's own scheduled job would load made-up tides. Add a cron for weather
     only. Replace the test that holds the current rule with one proving the
     weather cron runs on test and live and that the synthetic tide job can
     never run on either. Do not weaken that protection. Stay within the free
     Workers plan's 10 ms CPU for each run; measure and report the number.
  8. **Public API.** Add `GET /v1/destinations/:slug/weather` with a contract,
     route-table row, OpenAPI entry and generated API client, following the
     tides route. The contract carries the validated forecast and its
     provenance (source, source link/licence and fetch time), and an explicit
     unavailable state with a reason and no numbers. A forecast older than 3
     hours is unavailable; at 3 hours it is still valid. Never return old
     numbers as current.
  9. **Time and hour meaning.** All `now`, day boundaries, display times and
     freshness use the server clock in `America/Belem`, never the phone clock.
     `precipitation_probability` and `uv_index` describe the preceding hour:
     the 17:00 value is the chance from 16:00 to 17:00. The UI labels or words
     those intervals so the hour is not shown as a future hour.
  10. **Home page.** Show the temperature in the header over the island map
      (the pale blue pill with icon and temperature) and a weather card with
      now, feels like, when rain is likely, wind, source and time of the
      forecast. The card links to the weather page. The layout follows the
      home drawing; no sentence claims more than the data supports. If weather
      is unavailable, leave the weather out and change nothing else on the
      page.
  11. **Weather page, `/<locale>/weather`.** An app page, not a widget package,
      because a new package needs `package.json` and lockfile changes. In the
      order of the drawing: now with high and low; one sentence on the next
      rain; the next hours; feels like, wind, sun and humidity; sunrise and
      sunset; the next 5 days; source, licence and time of the forecast. If
      weather is unavailable, say so with a retry and show no numbers.
  12. **Wording rules.** Rain is called "likely" (and its translations) only
      from a precipitation probability of 50% up; below 50% use chance wording,
      never "likely". UV may carry a plain sun-protection note from UV index 3
      up, and no note below it. Never call a beach safe or excellent and give
      no advice the data cannot support.
  13. **Old card and old addresses.** Replace the old "no source" weather card
      on the tides page. Send the old app's `/weather` and `/clima` addresses
      to the new weather page in `tools/launch/old-app.ts` (302, as the other
      old addresses).
  14. **Offline.** No saved forecast copy is stored or shown offline; the
      weather endpoint is not added to the offline worker's `PUBLIC_API`
      allowlist. Offline the home page leaves weather out and the weather page
      shows unavailable with a retry, so no saved forecast is ever shown past
      the 3-hour limit.
  15. **Icons, privacy and i18n.** Weather icons are drawn here or carry a
      licence that allows this use. Nothing new is collected from visitors;
      the privacy page does not change. All strings and weather wording exist
      in en, pt-BR, es, fr, nl and de, with dates and units localized for
      `America/Belem`.

- **Design:**
  - Open-Meteo facts checked on 2026-12-28:
    [pricing](https://open-meteo.com/en/pricing),
    [terms](https://open-meteo.com/en/terms) and
    [licence](https://open-meteo.com/en/licence), also recorded in the
    [provider worksheet](../../spikes/08-upstream-providers.md#update-2026-12-28-open-meteo).
    The adapter requests the 10 variables above with `timezone=America/Belem`
    for at most 7 days; it derives high and low from the hourly values of the
    Belem day and records the model mix and source licences as given.
  - The adapter sits behind a `WeatherProvider` interface like the tide
    provider. The scheduled job follows the tide ingest's clock, sleep, timeout,
    bounded retries, schema rejection and D1 write patterns, with one last-good
    forecast row per destination storing source and fetch time plus the
    validated forecast. The launch Worker gets only the weather cron; its
    generated config keeps the synthetic tide job out of test and live.
  - The public route follows the tides contract shape: a strict success
    envelope with an available/unavailable union, no query keys (the API's
    server clock decides), and provenance. The 3-hour age is checked against
    the server clock at read time; missing or older data returns the
    unavailable reason, never stale values.
  - The home pill and card and the weather page read the API through the
    existing app data hook/read layer, not directly from Open-Meteo. All
    times are shown in Belem time from server fields. The old tides weather
    card becomes a link to the weather page and shows no forecast. The offline worker keeps
    weather out of its public cache.
  - The weather page is a hand-written app route `/<locale>/weather`; no new
    package or manifest is added.

- **i18n:** New strings for the home pill/card, the weather page, the tides
  card replacement, unavailable reasons and retry, rain wording and UV note,
  and the source/licence/rounding line in all six catalogs (`en`, `pt-BR`,
  `es`, `fr`, `nl`, `de`). Dates, numbers and units are formatted with `Intl`
  in `America/Belem`. Missing keys fail `pnpm i18n:check`.

- **Flags:** Applies SPEC.md §8 (upstream calls server-side; explicit error and
  freshness semantics; freshness fields), §9 (server-side timezone math in
  `America/Belem`, never the device clock) and §10/§10a (offline and six
  locales). D-32 is approved (owner, 2026-12-30); it does not change D-08,
  D-10, D-13 or D-30. The route is an app page rather than a widget package,
  which avoids package and lockfile changes. Replacing the tides widget's
  weather card matches the owner's brief for #228; the old "unavailable only"
  weather disposition is superseded now that D-32 is approved and the feature
  lands.

- **Checked facts not to overstate:** the 2026-12-28 point probe at -1.26,
  -48.56 answered from grid point -1.3005, -48.4834, about 9.6 km away, so the
  guide must not say the forecast is measured on the island. The model mix at
  that point today matches `ecmwf_ifs` except UV from `gfs_seamless`; it
  differs from `ukmo_seamless`. `ecmwf_ifs` alone has no UV, so the default
  stays. Open-Meteo may change the mix and its per-model licence; repeat the
  probe and recheck the credit when it changes.
