# Security and content gates (Phase 05, PR 05-7a)

Two gates that need no workflow. The string rule runs in `pnpm lint` (and so
in `pnpm check` and the CI lint step). The credential check is a manual
command today; only its unit tests run in `pnpm test`. CI wiring of the
credential check is part of PR 05-7b (the workflow PR, owner approval
required).

## Hardcoded user-facing strings (D-14)

- **Failure class:** copy lives in a component instead of the i18n catalogs, so
  five of six locales never see a translation.
- **Rule:** `i18n/no-user-facing-literal`, source in `tools/eslint-rules/`.
- **Where it runs:** as an error in `pnpm lint` (so `pnpm check` and the CI
  lint step) on `apps/app/src/**/*.{tsx,jsx}` and
  `packages/ui/src/**/*.{tsx,jsx}`. Its unit tests run in `pnpm test`.
- **Flags:** JSX text with a letter; string literals with a letter reached
  from a JSX child expression, including `{"x"}`, templates, ternaries,
  `||`/`??`/`&&` right sides, `+` concatenation, `as` assertions, `String("x")` and array children; the
  same forms as values of user-facing attributes; the `text` of
  `accessibilityValue`; and navigator option keys (`title`, `headerTitle`,
  `headerBackTitle`, `tabBarLabel`, `drawerLabel`) inside `options` /
  `screenOptions` JSX attributes (concise or block-body callbacks) and
  `setOptions({...})` calls; a plain data object with an `options` key is not
  flagged. The attribute
  list is `USER_FACING_ATTRIBUTES` in the rule (see
  [traps.md](traps.md#d14-hardcoded-string-expected-verdicts)).
- **Allowed:** text without letters (numbers, punctuation, symbols);
  `t("key")` calls and variables; non-user-facing attributes (`testID`,
  `role`, ...); test files and `*.stories.tsx` (excluded in
  `eslint.config.js`).
- **Escape:** `// eslint-disable-next-line i18n/no-user-facing-literal -- <reason>`
  (in JSX children: `{/* eslint-disable-next-line ... -- <reason> */}`
  on the line before the text). The reason is mandatory in review; use it for
  brand names and dev-only surfaces, not to skip translation.
- **Out of scope:** spread props (`{...{ title: "Close" }}`); copy outside JSX
  (constants, hooks, `Alert.alert`, `document.title`); `.ts` files; props
  of components outside `@guia-la/ui` that are not in the attribute list.
- **Proof:** `no-user-facing-literal.test.ts` lints the D-14 trap fixtures and
  compares with `expected.json`; `no-user-facing-literal.extended.test.ts` and
  `.round2.test.ts` and `.round4.test.ts` cover every expression form, every attribute and option key in the
  exported sets, the JSX-child escape, and loads `eslint.config.js` to prove
  the app and ui paths are enforced and tests/stories are not.

## No credential prompt on public pages (D-13a, D-13b)

- **Failure class:** an exported public page asks for a password, one-time code,
  login or account. D-13a (approved) promises no account to read public
  information; D-13b (proposed, no visitor accounts in v1) is served too, so
  the owner should confirm the wider claim.
- **Where it runs:** in CI, in the `ci.yml` workspace job right after the web
  export: `pnpm s1` exports to `apps/app/dist`, then `pnpm credentials:check`
  scans it. It needs the export: with no `apps/app/dist` (or no HTML page) it
  exits 2, which fails the job. Locally:
  `pnpm export:web && pnpm credentials:check` (optional dir argument, default
  `apps/app/dist`). It is **not** part of `pnpm lint`, `pnpm test` or
  `pnpm check`; those run only its unit tests on HTML fixtures. Exit 0 clean,
  1 finding, 2 nothing to check. Symlinks in the export are skipped.
- **Rules:** `password-input`; `credential-autocomplete` (`current-password`,
  `new-password`, `one-time-code`); `credential-form` (a form holding a
  credential field, any method) and `credential-field` (the same field outside
  a form, as react-native-web renders them), where a field is an
  input/textarea/select (not hidden) with a `name`/`id` segment such as
  `password`, `pwd`, `otp`, `token`, `secret` (`footpath`, `passenger` do not
  match); `login-prompt` for visible text, `aria-label`, `aria-placeholder`, `title`,
  `placeholder`, `alt` and submit/button values asking to sign in, enter a
  password or verification code, or create an account, in en, pt-BR, es, fr,
  nl and de. Phrases may be split across tags or lines and may use HTML
  entities. Scripts, styles and comments are ignored. There is **no negation
  handling**: "sign-in is not required" is still flagged, because a false
  negative hides a real prompt while a false positive only costs a reworded
  string or an allowlist entry. The phrase list is **best-effort**: the
  structural checks (`password-input`, `credential-autocomplete`,
  `credential-form`, `credential-field`) are the hard signals and the phrase
  list only adds a safety net on top. German and Dutch stems such as
  `passwort` and `wachtwoord` match inside compounds ("Einmalpasswort"). Block-level and interactive tags separate
  phrases; inline tags (`span`, `strong`, ...) do not.
- **Output:** `<file>:<line>: <rule> — <snippet>`.
- **Limits:** it reads static HTML; a field injected only by client JavaScript
  after load, passkey/WebAuthn flows, and prompts rendered as images are
  outside it (the JS-disabled E2E and the a11y gate cover rendered pages).
  The phrase list is a heuristic and errs toward flagging (German "anmelden"
  also matches "Für die Tour anmelden").
- **Allowlist:** copy that legitimately trips the list goes in
  `tools/no-credential-check/allowlist.json`:
  `{ "entries": [{ "phrase": "<exact visible text>", "reason": "<why>" }] }`.
  The phrase must equal, after whitespace collapse, the whole visible text of
  one element (or one `aria-label`/`title`/`placeholder`/`alt`/button value);
  a longer element that merely contains it, or an attribute that merely
  contains it, is still flagged. An entry also hides the phrase when it is a
  whole `<a>` or block element, so keep entries narrow. An explicit
  `--allowlist` path that does not exist exits 2. Every entry needs
  a non-empty reason, else the CLI exits 2. The file is empty today; each entry
  needs owner review in the PR that adds it.
- **Tests:** `no-credential-rules.test.ts`, `.extended.test.ts`, `.round2.test.ts` and `.round3.test.ts` and `.round4.test.ts`
  (parsing, phrases, negatives, fields, symlinks, CLI).
