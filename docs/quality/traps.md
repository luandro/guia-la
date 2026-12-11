# Regression trap index

Phase 05, PR 05-3. This table is the contract between the trap harness and
every later phase: it names each trap's failure class, the test that guards
it, and — for pending traps — the exact module and export Phase 08 must
create. Extend the list; never duplicate a trap
([phase-05.md:106-115](../../planning/src/phases/phase-05.md#L106)).

Run them with `pnpm vitest run packages/testing/regressions`.

## Statuses

- **active** — the test asserts today's honest behaviour and fails when that
  behaviour regresses.
- **pending** — an `it.todo` names the unstarted work, plus an absence guard
  that fails as soon as the Phase 08 export appears.
- **active (fixture)** — the fixture and its expected-verdict manifest are
  guarded now; the gate assertion that consumes them lands with the ESLint
  rule in 05-7.

## The six traps

| Trap | Failure class | Test | Fixture / harness | Status |
| --- | --- | --- | --- | --- |
| `legacy-60-spinner` | async view with no deadline, empty, error or retry state (#60) | `packages/testing/regressions/legacy-60-spinner.test.ts` | `networkFail("down"/"hang")` driven through `startJourneyAttempt` into the journey reducer under fake timers; related coverage: `apps/app/src/hooks/use-destination.test.ts` | active |
| `legacy-62-tide-rollover` | UTC date key shows the wrong tide day after 21:00 local (UTC-3) (#62) | `packages/testing/regressions/legacy-62-tide-rollover.test.ts` | `packages/fixtures/cotijuba/tides.json` (year boundary, 21:30 local point) driven through `resolveTideDay` in `apps/api/src/tides.ts` with explicit instants; related coverage: `apps/api/test/tides*.test.ts` | active (07-4c, 2026-12-06) |
| `legacy-64-boat-validity` | next-boat logic ignores weekday mask and validity window (#64) | `packages/testing/regressions/legacy-64-boat-validity.test.ts` | `packages/fixtures/cotijuba/boats.json` (weekday masks, one expired window) driven through `nextDepartures` in `apps/api/src/boats.ts` with explicit instants; related coverage: `apps/api/test/boats*.test.ts` | active (07-4b, 2026-12-06) |
| `legacy-66-offline-nav` | `navigator.onLine` gates navigation (#66) | `packages/testing/regressions/legacy-66-offline-nav.test.ts` | happy-dom renders the real Places list route with `navigator.onLine = false`; only the data seam, router and safe-area provider are mocked | active |
| `d14-missing-translation-key` | a locale catalog lacks a key the UI renders (D-14) | `packages/testing/regressions/d14-missing-translation-key.test.ts` | real `apps/app/src/i18n/locales/*.json`, one key removed in memory | active |
| `d14-hardcoded-string` | a user-facing literal lives outside the i18n layer (D-14) | `packages/testing/regressions/d14-hardcoded-string.test.ts` + `tools/eslint-rules/no-user-facing-literal.test.ts` + `fixtures/d14-hardcoded-string/` | `violating.tsx` / `clean.tsx` parsed by the TypeScript compiler API (fixture guard), then linted by the real `i18n/no-user-facing-literal` rule and compared with `expected.json`; the rule runs in `pnpm lint` over `apps/app/src` and `packages/ui/src` | active |

Each active trap asserts honest behaviour, never a mocked success. The
backend-down and hanging-load cases run through the production attempt driver
(`startJourneyAttempt`) and its deadline timer, not by dispatching `failed` or
`deadlineExceeded` by hand. The offline case renders the real Places list and
flips the real `navigator.onLine` flag. The i18n case runs the real
completeness check. The hardcoded-string case inspects the JSX AST, so a
comment that still says `Entrar` cannot keep the violating fixture green.

### Location exception

`legacy-60` and `legacy-66` guard app wiring, but they live under
`packages/testing/regressions/`, as plan row 05-3 pins. They import the app
through the `@/*` path in `packages/testing/tsconfig.json`. This is a
test-only dependency from the package on the app; no production package
depends on the app. If the app's module layout changes, moving these two traps
to `apps/app` is the follow-up.

## Pending activation contract (Phase 08)

Phase 08 implements exactly these paths and names; its plan must import them.
A different location would leave the absence guard green forever.

| Trap | Module (source of truth) | Export | Package re-export | Where it runs |
| --- | --- | --- | --- | --- |
| `legacy-62-tide-rollover` | `apps/api/src/tides.ts` | `resolveTideDay` | none: implemented and consumed server-side (07-4c retargeted this pin from `packages/core/src/tides.ts`) | server-side; the widget consumes the API response |
| `legacy-64-boat-validity` | `apps/api/src/boats.ts` | `nextDepartures` | none: implemented and consumed server-side (07-4b retargeted this pin from `packages/core/src/transport.ts`) | server-side; the widget consumes the API response |

`packages/core/src/schedule.ts` holds the zod schemas for the synthetic boat
and tide fixtures. It deliberately does **not** hold `resolveTideDay`: that is
server behaviour, not a fixture shape. The boat logic is `nextDepartures` in
`apps/api/src/boats.ts` and the tide logic is `resolveTideDay` in
`apps/api/src/tides.ts`; both traps are active.

### How the guard works

- It dynamically imports the pinned module by a computed `file://` URL, so
  `tsc` never rejects a module that does not exist yet.
- Only a module-not-found error (`ERR_MODULE_NOT_FOUND` / `MODULE_NOT_FOUND`)
  with the file absent counts as "contract still absent". A module that
  exists but fails to load is re-thrown, so a broken Phase 08 module turns the
  guard red instead of quietly passing.
- It also checks the `@guia-la/core` package root, because the contract
  requires a re-export.
- The `it.todo` entry is the report's visible "pending — Phase 08" marker.
  This is not a skip and nothing is silenced: the guard actively asserts
  absence and fails loudly on arrival.

### Activation steps (Phase 08)

1. Implement the function at the pinned path with the pinned export name.
2. Re-export it from `packages/core/src/index.ts`.
3. Remove the `it.todo` and replace the absence guard in the trap file with
   the real behaviour test:
   - `legacy-62-tide-rollover`: 21:30 local on 31 December resolves to that
     local tide day, not 1 January UTC.
   - `legacy-64-boat-validity`: a departure outside the weekday mask or the
     validity window is never chosen, and a wrong departure is not labelled
     "tomorrow".
4. Keep the trap id; the issue reference and fixture stay the same.
5. If Phase 08 renames or moves the function, update this table and the guard
   in the same PR. The guard is only as good as the path it pins.

## Fixtures

| File | Contract | Shape it carries |
| --- | --- | --- |
| `packages/fixtures/cotijuba/boats.json` | `boatScheduleSchema` in `packages/core/src/schedule.ts` | weekday masks, ascending local departures, validity windows including one expired schedule |
| `packages/fixtures/cotijuba/tides.json` | `tideSeriesSchema` in `packages/core/src/schedule.ts` | ascending America/Belem wall times crossing 31 Dec → 1 Jan, including 21:30 on 31 December |

Both files are synthetic, contain no personal data or media, and are loaded
through `loadBoats` / `loadTides` in `@guia-la/fixtures` (static JSON imports,
Metro-safe, same Result contract as the places loader). Malformed data is
`{ ok: false, error }`, never a throw and never an empty list that a screen
would render as "nothing today".

## d14-hardcoded-string expected verdicts

`packages/testing/regressions/fixtures/d14-hardcoded-string/expected.json`
pins the contract for the PR 05-7 ESLint rule:

- rule id `i18n/no-user-facing-literal` (implemented in
  `tools/eslint-rules/`, PR 05-7a; the id is unchanged);
- `violating.tsx` — **2 errors**: the JSX text `Entrar` and the
  `aria-label="Entrar"` accessible name;
- `clean.tsx` — **0 errors**: both strings come from `t("common.signIn")`.

The rule test (`tools/eslint-rules/no-user-facing-literal.test.ts`) lints both
files with the real rule and compares kind, attribute and literal with
`expected.json`. Scope: JSX text, braced string, template, ternary, logical and
concatenated literals, the `text` of `accessibilityValue`, navigator option
keys, and the user-facing attributes `accessibilityLabel`, `accessibilityHint`,
`aria-label`, `aria-description`, `aria-roledescription`, `aria-valuetext`,
`aria-placeholder`, `title`, `placeholder`, `alt`, `label`, `description`,
`actionLabel`, `retryLabel`, `message`, `hint`, `error`,
`trailingAccessibilityLabel` (the exported `USER_FACING_ATTRIBUTES`). Out of
scope: spread props and copy outside JSX
(see [security-gates.md](security-gates.md)). Test files and `*.stories.tsx` are excluded in
`eslint.config.js` (they assert on or demo literal copy); a deliberate literal
(brand name) needs `// eslint-disable-next-line i18n/no-user-facing-literal -- <reason>`.
The fixture trap test guards that the fixture still represents the violation and the
clean case still does not. It does not assert that today's ESLint run is
green, which would be a mocked success.
