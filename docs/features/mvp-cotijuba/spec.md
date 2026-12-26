# Spec: Cotijuba MVP

1. **Host lookup.** For each widget route, compose looks for `apps/app/src/widget-hosts/<id>.tsx`. If it exists, the generated route renders its default export with `locale`, `t` and `widget` (the widget package's exports, because only generated files may import a widget package). If not, the route keeps today's placeholder. The generated route is the only file that may import a host.
2. **Exclusion.** A host of a widget outside the profile must not reach the bundle. The existing exclusion checks still pass.
3. **API address.** `app.config.ts` reads the optional `APP_API_URL` and publishes it as `extra.apiUrl`. It must be an http(s) URL without credentials; anything else fails the build and names the variable. Unset on web means same origin. Unset on native means there is no API, and API screens show the error state.
4. **Reads.** Hosts read only through `@guia-la/api-client`, for the build's destination. A read that has not settled in 5 s becomes an error with retry. A late answer, or one for a previous locale or route, is ignored.
5. **Transport host.** Shows `NextDepartureCard` (with provenance) and `ScheduleList`. Opening a route shows `RouteDetail` with a way back. Each read has its own loading, error and retry state, so one failure does not hide the other.
6. **Static export.** Export makes no network call. The raw HTML of a hosted route holds the loading state and one page per locale.
7. **Tides and local services** have hosts under the same rules. The places list links every connected screen of the destination, in the visitor's language, and each screen links back to it. With no tide series the tides screen says so and shows no height.
8. **Proof runs** use the real API Worker in workerd with a seeded local D1, never a mocked response.
