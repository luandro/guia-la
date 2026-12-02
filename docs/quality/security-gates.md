# Security and content gates (Phase 05, PR 05-7a)

Two gates that need no workflow. CI wiring is part of PR 05-7b (the workflow
PR, owner approval required); until then they run locally and in
`pnpm lint` / `pnpm test`.

## Hardcoded user-facing strings (D-14)

- **Failure class:** copy lives in a component instead of the i18n catalogs, so
  five of six locales never see a translation.
- **Rule:** `i18n/no-user-facing-literal`, source in `tools/eslint-rules/`.
  Enforced as an error by `pnpm lint` on `apps/app/src/**/*.tsx` and
  `packages/ui/src/**/*.tsx`.
- **Flags:** JSX text with a letter; `{"x"}` and template-literal children;
  string, braced-string and template-literal values of user-facing attributes
  (list in [traps.md](traps.md#d14-hardcoded-string-expected-verdicts)).
- **Allowed:** text without letters (numbers, punctuation, symbols);
  expression values such as `t("key")`; non-user-facing attributes (`testID`,
  `role`, ...); test files and `*.stories.tsx` (excluded in
  `eslint.config.js`).
- **Escape:** `// eslint-disable-next-line i18n/no-user-facing-literal -- <reason>`
  (in JSX children: `{/* eslint-disable-next-line ... -- <reason> */}`). The
  reason is mandatory in review; use it for brand names and dev-only surfaces,
  not to skip translation.
- **Proof:** `tools/eslint-rules/no-user-facing-literal.test.ts` lints the
  D-14 trap fixtures and compares with `expected.json`.

## No credential prompt on public pages (D-13a, D-13b)

- **Failure class:** an exported public page asks for a password, one-time code
  or login. D-13a (approved) promises no account to read public information;
  D-13b (proposed, no visitor accounts in v1) is served too, so the owner
  should confirm the wider claim.
- **Run:** `pnpm export:web && pnpm credentials:check` (optional dir argument,
  default `apps/app/dist`). Exit 0 clean, 1 finding, 2 nothing to check.
- **Rules:** `password-input` (`<input type=password>`),
  `credential-autocomplete` (`current-password`, `new-password`,
  `one-time-code`), `credential-form` (`<form method=post>` with a
  credential-named field), `login-prompt` (visible text or
  `aria-label`/`title`/`placeholder`/`alt` such as "sign in", "log in",
  "password", and the pt-BR, es, fr, nl, de equivalents). Scripts, styles and
  comments are ignored.
- **Output:** `<file>:<line>: <rule> — <snippet>`.
- **Limit:** it reads the static HTML; a field injected only by client
  JavaScript after load is outside it (the JS-disabled E2E and the a11y gate
  cover rendered pages).
- **Tests:** `tools/no-credential-check/no-credential-rules.test.ts` on small
  HTML fixtures and the CLI.
