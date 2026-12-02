# D-14 hardcoded-string trap fixture

Input for the `d14-hardcoded-string` regression trap. The ESLint rule itself
lands in PR 05-7; this directory ships the fixture and the expected verdicts so
the rule can be written against a fixed input.

- `violating.tsx` — a component with the visible text `Entrar` and the
  accessible name `aria-label="Entrar"`. Both are user-facing literals outside
  the i18n layer. Expected: **2 errors** from `i18n/no-user-facing-literal`
  (one JSX text, one JSX attribute).
- `clean.tsx` — the same component with both strings supplied by `t`. Expected:
  **0 errors**.
- `expected.json` — machine-readable verdicts for the 05-7 rule test.

The rule id `i18n/no-user-facing-literal` is the proposed contract. If 05-7
picks another id, update `expected.json` in the same PR; the trap index
(`docs/quality/traps.md`) and this fixture are the fixture's only callers.

This fixture is not imported by the app and is not part of any production
bundle. It contains no real copy from the product; `Entrar` is a generic
Portuguese label used only to make the violation obvious.
