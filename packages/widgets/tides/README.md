# @guia-la/widgets-tides

Tides and weather for a destination (Phase 08, units 08-4a and 08-4b).

## Contract

- **Data:** `GET /v1/destinations/:slug/tides` through `@guia-la/api-client`
  (`tideLoader(client, slug)`). The server picks the destination's local day,
  the points and the answer's validity (`meta.valid_until`). The widget never
  fetches another URL and never does date arithmetic on the device clock.
- **Curve:** always shown with source, station, checked-at (`series.fetched_at`)
  and valid-until.
- **Table:** an answer with `table` holds the highs and lows of a published
  table and no other height, so they are listed and nothing is drawn between
  them. The list says which place the times are for, that the tide here
  differs, and that it is not for navigation; it links the table and its
  license, and carries checked-at and valid-until like a curve.
- **Unavailable:** the server's reasons (`no_series`, `stale`,
  `provider_failed`, `series_invalid`) render with no values. A held answer
  whose validity has passed renders `expired` with its end instant, even while
  the screen stays open. There is no fallback data (legacy #62).
- **Loading:** a read that has not settled after `TIDE_DEADLINE_MS` (5 s)
  becomes an error with retry (legacy #60). The shared AsyncState of 08-8a
  replaces this local deadline.
- **Weather:** `WeatherCard` takes no data. No weather feed is approved or
  ingested in v1, so it only says that weather is unavailable.

## Config schema

None yet. Per-widget freshness thresholds arrive with 08-9.

## Offline policy

Not cached in this unit. 08-6w adds snapshots: an expired curve stays
suppressed offline and weather stays unavailable.

## Route wiring

The generated route stub still renders the `state` placeholder. Passing a
loader needs the app's API base and a compose change (08-10f / 08-2j).

## Stories

`src/tides.stories.tsx`: Empty, Loading, Curve, Table, ExpiredAfterMidnight,
SeriesEndedMidMonth, Stale, ProviderFailed, NoSeries, SeriesInvalid,
ErrorWithRetry, WeatherUnavailable.
