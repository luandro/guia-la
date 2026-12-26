# Phase 08-1e — Upstream provider comparison

**Disposition.** Cotijuba tides and weather stay unavailable until a source is cleared.
Since 2026-12-26 tides have one: [the Navy's 2027 table](#update-2026-12-26-the-navys-table).
Serra has no tides or weather widget in this phase. No provider was activated.
Primary sources below were accessed on **2026-12-13**. Prices are public reference prices
in the listed currencies. No accounts, credentials, API probes or paid calls were used.

## Scope and call budget

- [Phase 07 ingestion contract](../features/phase-07-api/spec.md#requirements)
  defines the fixture-only tide provider, the local-day window and bounded retries.
  The [as-built cron evidence](../features/phase-07-api/plan.md#L918) records
  midnight America/Belem (`0 3 * * *` UTC); the [retry count](../features/phase-07-api/plan.md#L964)
  is four total attempts per target.
- [Phase 08 profiles and reads](../features/phase-08-verticals/spec.md#design)
  put tides and a display-only unavailable weather card in Cotijuba. Serra Vidraça
  is a [synthetic fixture](../../packages/fixtures/serra/destination.json); a real
  Serra pilot needs an owner-confirmed location, elevation and time zone.
- For comparison, assume one weather refresh daily at the same UTC cadence,
  with the same retry ceiling. Weather has no approved schedule or public contract.
  This prices a daily forecast card. Hourly refresh would need a new budget.
- Each target uses one fixed coordinate or station and one request per attempt.
  Tide uses a sampled series for one local day. Weather uses one model selection,
  at most ten variables and at most seven days of forecast per request.
  Discovery, backfills, extra endpoints and concurrent providers are outside this budget.

| Workload, 31-day month | Scheduled calls | Ceiling with retries | Daily ceiling |
| --- | ---: | ---: | ---: |
| Cotijuba tide, one station and one sampled-series endpoint | 31 | 124 | 4 |
| Cotijuba weather, one fixed forecast location | 31 | 124 | 4 |
| Future weather, Cotijuba plus one real Serra destination | 62 | 248 | 8 |
| Shared service, Cotijuba tide plus two weather locations | 93 | 372 | 12 |
| Current unavailable disposition or one manual annual upload | 0 cron calls | 0 cron calls | 0 |

Each additional weather location adds up to 124 calls/month. A separate tide
extremes request would double the tide budget to 248/month and 8/day.
These ceilings assume a future adapter meters **outbound attempts** across cron
redelivery and overlapping jobs, with limits per provider and account. Stop at
the cap or on quota rejection. Widget loads and offline reads add zero calls.
Only fixed destination coordinates go upstream. The approved ceiling is free-tier
only. Keys, spend, and cloud activation need separate owner approval.
[D-08](../../planning/decisions.md#d-08--ci-and-build-budget) · [Approval list](../security/APPROVAL-LIST.md#always-ask-first)

## Tide candidates — Cotijuba

| Source and coverage | Rights, attribution and storage | Quota, rate and modeled cost |
| --- | --- | --- |
| **OCA Prevê / UFPA.** Exact island station PP000010, 2026 annual predictions. The site flags lack of a local hydrographic zero tie and limits predictions to informational use. 2027 island coverage unknown. [Station index][oca] · [2026 table][oca26] | Copyright notice and source credit are visible. License, required credit wording, digitization, API redistribution, and shared/offline caching rights are unknown. Keep the legacy 2025 JSON out of the pilot. 2025 table (unavailable: [URL][oca25] redirect-loops as of 2026-12-13) · [Legacy rights matrix](../legacy/rights-matrix.md#L25) | Public PDF with no listed download charge. Feed, scheduled-use terms, quotas, burst limit and any publication fee unknown. Manual path has zero cron calls and US$0 API spend. |
| **Marinha / CHM.** Official annual high/low predictions list Ilha do Mosqueiro and Porto de Belém in 2026 and 2027. Suitability for Cotijuba and availability of a sampled island series are unknown. [2026 index][chm26] · [2027 index][chm27] | BNDO provides public downloads and may attach restrictions to requested data. Required credit and permission to transcribe, serve through the API and cache these specific outputs remain unknown. Use CHM/DHN plus the actual station and edition in provenance. [BNDO access][chm] | Public download is free. Automated endpoint quota and burst limit unknown. Manual path has zero cron calls and US$0 API spend. |
| **WorldTides.** Worldwide coordinate predictions with sampled heights and datum metadata. Cotijuba source/station, datum and local accuracy unknown. [Coverage][wtCoverage] · [API][wtApi] | Display the returned copyright or a terms-approved alternative. Website subscriptions allow shared server-side caching and display to unlimited visitors on one public website accessible without a login; they do not cover login web apps or mobile distribution. Mobile plans allow reuse only for the requesting user, with a separate prediction request per user. Shared native snapshots and public API redistribution require explicit permission. [Terms][wtTerms] | One credit for up to seven days of heights at 30-minute intervals. Budget up to 124 credits/month assuming every attempt is charged. The 100 trial credits are valid for one month, so they would cover 25 worst-case days only within that month. [Trial][wtRegister] For web-only display, the published Website tier is US$7.49/month for 1,000 credits and covers the modeled 124 credits/month. US$4.99/month for 20,000 credits is the Mobile tier, not the web bound. Burst limit and a quote for the full native/offline distribution model are unknown. [Pricing][wtPrice] · [API credits][wtApi] |
| **Stormglass.** Global sampled sea level and separate extremes endpoint. Station metadata includes distance and operator. Cotijuba station, estuary performance and local datum alignment unknown. [Tide docs][sgTide] | Terms grant limited service access. Required attribution, upstream-source obligations, shared cache, public API redistribution and offline retention rights are unknown and stay pending; no public distribution right is recorded here. [Terms][sgTerms] | Free €0 at 10 requests/day is for evaluation and non-commercial use only: the terms state the free test plan is solely for evaluation prior to purchasing a paid plan, not indefinite ongoing use. Record €0 as an evaluation budget, not a public-use budget. Four/day (or eight with extremes) would fit the quota for tides alone during evaluation. Both the main pricing page and the marine product page list Small at €19/month, 500/day, with commercial use; Medium is €49/month at 5,000/day. The FAQ instead says commercial use needs Medium or above, so confirm Small plan rights in writing before relying on it. Burst limit and a quote with cache/distribution rights unknown. [Pricing][sgPrice] · [Product plans][sgMarine] · [FAQ][sgFaq] · [Terms][sgTerms] |

## Weather candidates — Cotijuba and future Serra sites

| Source and coverage | Rights, attribution and storage | Quota, rate and modeled cost |
| --- | --- | --- |
| **Open-Meteo Forecast.** Global model coverage by coordinate, including Brazil. Grid/elevation representativeness for the island and a real Serra trail site remains unverified. [Forecast docs][omDocs] | API data are offered under CC BY 4.0, which permits shared/offline storage and redistribution, including commercial reuse of the data. That licence does not cover every underlying source on the same terms: the licence page lists per-source licences, for example UK Met Office data under CC BY-SA, so check and credit the licence of the model actually selected. Credit Open-Meteo and applicable source data, link the license and indicate transformations. Link to Open-Meteo next to each location where its data is displayed. Hosted free API access is limited to non-commercial use. [Terms][omTerms] · [License][omLicense] | US$0 if eligible. Listed free limits 600/min, 5,000/hour, 10,000/day and 300,000/month. Eight/day and 248/month fit. A request counts as multiple calls only above 10 variables or over 2 weeks, so the worksheet cap (at most ten variables, at most seven days) stays one call per request. Standard paid budget 1M calls/month with no daily limit and fixed pricing without per-call overage; the paid amount is not shown on the pricing page accessed, so it stays unknown. [Pricing][omPrice] |
| **HG Brasil Weather.** Forecast by Brazilian city or coordinates, resolved to a city. Check which city Cotijuba resolves to and whether the returned forecast represents the chosen Serra terrain. [Weather docs][hgDocs] · [Location lookup][hgLoc] | Terms §11.5 restrict API-returned data to the user's own benefit and prohibit commercialization through other sites or any other means. On that wording, public serving and offline redistribution are not granted; seek written clarification before any proposed public or offline distribution. Terms also describe third-party sources; exact attribution for any permitted use is still to confirm. [Terms][hgTerms] | R$0 at 30 requests/day and one city/day, with a forecast of three days — shorter than this worksheet's seven-day request ceiling, so the free tier cannot fill a seven-day request as modeled. Cotijuba-only fits the request cap at four/day if eligible. Two distinct cities exceed the free city cap even at two calls/day. Member lists R$39.90/month equivalent at R$479 billed annually, with 1,000 requests/day, ten cities/day and a seven-day forecast. Pricing footnote ¹ applies to Enterprise historical-data city allowances. [Terms §11.2][hgTerms] describes a monthly subscription quota, so confirm how it applies alongside Member's advertised daily forecast limits. Burst and overage terms unknown. [Pricing][hgPrice] |
| **Stormglass Weather.** Global coordinate forecast also covers land. Validate model and representativeness at Cotijuba and a selected Serra site. [Weather docs][sgWeather] | Same unresolved attribution, redistribution and cache terms as tides; free use is evaluation-only (see tide row), so public distribution rights stay pending regardless of quota. [Terms][sgTerms] | €0 is an evaluation budget only, at up to eight/day for two weather sites during evaluation. Cotijuba tide plus two weather locations can reach 12/day on the same account and exceeds the free 10/day quota. A lower shared cap would address quota alone, not rights: any public pilot would need an owner-approved paid plan (both pricing pages list Small commercial use at €19/month for 500/day, while the FAQ says Medium and above) with distribution rights confirmed in writing. [Pricing][sgPrice] · [Product plans][sgMarine] · [FAQ][sgFaq] |

OpenWeatherMap, used for weather refreshes in the legacy app
([legacy rights matrix](../legacy/rights-matrix.md#L28), licence unknown), is not
evaluated as a candidate here: the Phase 08 plan names no weather provider, so
considering it would be a new candidate decision rather than a gap in this
comparison.

## Follow-up and manual path

- **Owner and data editor:** Ask OCA/LAPMAR first for dated permission for the
  Cotijuba edition, a sampled series if available, datum, local time convention,
  required credit, and permission to transform, serve and retain offline.
  Ask CHM/BNDO for the same rights and station suitability if pursuing its tables.
- **API maintainer:** For a future WorldTides or Stormglass evaluation, verify
  station and datum, subdaily samples spanning the local day, per-attempt units
  and burst limits. For WorldTides, the published Website tier bounds web-only
  display; obtain a quote for the full public API plus offline/native model,
  which the published tiers do not cover. For Stormglass, treat the free plan
  as evaluation-only, confirm in writing whether Small (€19/month on both
  pricing pages) or Medium (per the FAQ) carries commercial and distribution
  rights, and obtain a quote covering cache, public API and offline retention.
- **Owner and weather maintainer:** Determine hosted free-use eligibility for
  Open-Meteo (including the per-model source licence, e.g. UK Met Office
  CC BY-SA), or obtain a fixed commercial quote. For HG Brasil, seek written
  clarification of terms §11.5 before any public or offline distribution,
  confirm city resolution, tier eligibility, attribution and how the monthly
  subscription quota in [terms §11.2][hgTerms] applies alongside Member's
  advertised daily forecast limits, and note
  the free forecast is three days against the seven-day worksheet ceiling.
  Compare forecast resolution and elevation at each actual pilot location.
- **Manual fallback:** An editor may prepare a rights-cleared, provenance-stamped
  upload for an approved station and edition. Record issuer, source URL and edition,
  permission evidence, station and coordinates, datum, units, time zone, validity,
  checked-at and reviewer. Verify against the source and expire at the validity
  boundary. An extrema-only table can support a separately approved table display.
  The daily curve requires actual sampled predictions. Until the evidence exists,
  keep explicit unavailability and preserve previous valid-source provenance.

### Update 2026-12-26: the Navy's table

The owner chose the manual path with the Navy's 2027 table for Ilha do Mosqueiro.
What this worksheet asks to be recorded for it:

| Asked for | Recorded |
| --- | --- |
| Issuer, source, edition | Marinha do Brasil, Centro de Hidrografia da Marinha (DHN/CHM); [2027 index][chm27]; 64th edition, pages 28 to 30 |
| Permission evidence | The footer of that index page: "Todo o conteúdo deste site está publicado sob a licença Creative Commons Atribuição-SemDerivações 3.0 Não Adaptada" ([CC BY-ND 3.0](https://creativecommons.org/licenses/by-nd/3.0/deed.pt_BR)), read on 2026-12-26 |
| What stays open | The Navy's [terms for nautical data](https://www.marinha.mil.br/chm/dados-do-segnav-termo-de-uso/termo-publico-de-cessao-de-direito-de-uso) ask for its express authorization to publish on another site and don't say whether tide tables count. No written confirmation was asked for |
| Decision | The owner, knowing both texts, decided on 2026-12-26 to publish it as public data without writing to the Navy |
| Conditions kept | Credit and both links on the screen; figures unchanged and shown as the list they are, with no curve; the copy leaves the site when `COTIJUBA_TIDES` leaves `tools/launch/content-sql.ts` |
| Station, level, zone | 01° 09'.9 S, 48° 28'.4 W; heights in metres, mean level 1.95 m, 45 components, chart 304; UTC-3 |
| Fit for Cotijuba | About 12 km away; the differences are in [the table's notes](../../tools/launch/tides/README.md), and the screen says that the tide differs |
| Validity and check | 2027-01-01 to 2027-12-31; every figure read twice on 2026-12-26 |

## Worksheet audit and handoff

- [08-1e audit](../features/phase-08-verticals/plan.md#L391) reviewed against
  the two matrices, the 31-day budget, the unknowns with follow-up owners and
  the OCA/manual dispositions above. Coverage evidence is documentary.
- [08-11 handoff](../features/phase-08-verticals/plan.md#L407) can attach this
  worksheet with unavailable dispositions. Weather acceptance still requires
  the owner's explicit unavailable-only acceptance per the plan.

[oca]: https://oca.eco.br/pt_br/banco-de-dados/tabua-de-mares/
[oca26]: https://oca.eco.br/wp-content/uploads/2026/03/PP000010_previsao.pdf
[oca25]: https://oca.eco.br/wp-content/uploads/2025/01/PP_000010.pdf
[chm]: https://www.marinha.mil.br/chm/bndo/acesso
[chm26]: https://www.marinha.mil.br/chm/tabuas-de-mare-6
[chm27]: https://www.marinha.mil.br/chm/tabuas-de-mare-2027
[wtCoverage]: https://www.worldtides.info/about
[wtApi]: https://www.worldtides.info/apidocs
[wtTerms]: https://www.worldtides.info/terms
[wtPrice]: https://www.worldtides.info/developer
[wtRegister]: https://www.worldtides.info/register
[sgTide]: https://stormglass.io/our-tide-api-better-than-ever/
[sgTerms]: https://stormglass.io/terms-and-conditions/
[sgPrice]: https://stormglass.io/pricing/
[sgMarine]: https://stormglass.io/marine-weather/
[sgFaq]: https://stormglass.io/faq/
[sgWeather]: https://stormglass.io/global-weather/
[omDocs]: https://open-meteo.com/en/docs
[omTerms]: https://open-meteo.com/en/terms
[omLicense]: https://open-meteo.com/en/licence
[omPrice]: https://open-meteo.com/en/pricing
[hgDocs]: https://hgbrasil.com/docs/weather/
[hgLoc]: https://hgbrasil.com/docs/weather/finding
[hgTerms]: https://console.hgbrasil.com/terms
[hgPrice]: https://hgbrasil.com/pricing/
