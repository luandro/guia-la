# Security and content gates (Phase 05, PR 05-7a and 05-7b)

PR 05-7a added two gates that need no workflow change. The string rule runs in
`pnpm lint` (and so in `pnpm check` and the CI lint step). The credential
check runs in the CI workspace job after the web export (wired with the
owner-approved CI gate changes) and by hand; its unit tests run in
`pnpm test`. PR 05-7b adds the gitleaks and dependency-review jobs described
under [Security gates](#security-gates).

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

## Security gates

Phase 05, PR 05-7b (workflow half of plan row 05-7). Two jobs in
`.github/workflows/ci.yml`, both in the Fast gate's `needs`, so its
all-success rule makes them required. Merging this PR needs a recorded owner
approval (workflow file).

| Job | Failure class it catches | Runs |
|---|---|---|
| `gitleaks` | A secret-shaped string committed anywhere in the scanned range | Pull request: commits `base..head`. Push to main: full history. |
| `dependency-review` | A dependency change that adds a high or critical advisory | Always runs; applies only on a pull request that changes a manifest, lockfile or workflow file. |

### gitleaks

- MIT binary, not `gitleaks-action` (needs a `GITLEAKS_LICENSE` on organization repos and is not MIT since v2).
- Pinned: `GITLEAKS_VERSION` 8.30.1 and the SHA-256 of the linux x64 tarball. The job checks the hash before extracting or running anything. Source of the hash: <https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_checksums.txt>. Bump both together.
- Pre-flight `scripts/ci/gitleaks-pr-guard.sh` (pull requests) fails closed when either SHA is empty or not a commit (gitleaks would scan an empty range and exit 0). It also guards against a PR controlling its own scan: a change to `.gitleaksignore`, `.gitleaks.toml` or `.gitattributes` at any depth, to anything under `scripts/ci/`, or a line carrying the gitleaks inline allow directive that ANY commit of `base..head` adds (gitleaks scans every commit, so a net diff would miss add-then-remove). The directive scan reads `git log -p -m -U0 --text` from a temp file and counts only additions inside hunks, so a `++ ` content line and a diff over 64 KB are handled. A git error (for example no merge base) fails closed.
- Approval is bound to the exact head commit. The guard passes only if an issue comment on the PR, by the repository owner (login compared case-insensitively), has a line exactly `gitleaks-config-approved <full 40-char head sha>`. It reads `gh api --paginate --slurp repos/{repo}/issues/{n}/comments` live, so a re-run sees comments posted after the event; a later push changes the SHA and voids the approval. The owner posts the line after reviewing that exact head, then re-runs the job. Any API or parse error fails closed. Only this job holds `pull-requests: read`.
- Agents must never post the approval line: they share the owner's `gh` login, so the login does not prove a human decided. The PR evidence must say who posted it and when.
- `github.repository_owner` is a user login today. If the repository moves to an organization, no comment author will match it and the guard fails closed permanently; change the owner check (an org admin or team) in the same move.
- This PR changes `scripts/ci/`, so it needs the approval line for its final head.
- The scan uses `--log-opts="-m $BASE_SHA..$HEAD_SHA"` (push: `-m`). `-m` also diffs merge commits, which plain `git log -p` skips, so a secret added only in a conflict resolution is caught (verified locally with a merge-only canary: exit 0 without `-m`, exit 1 with it). It was chosen over an extra `gitleaks dir` pass, which would rescan fixtures without fingerprints.
- `--redact` hides the secret; the log names rule, file, line and commit, never the value. Exit code 1 on any finding fails the job.
- Reviewed false positives go in `.gitleaksignore` as fingerprints with a reason. One entry exists: a fixture in `tools/bundle-scan/bundle-rules.test.ts` that builds a fake token from fragments. The ignore matches by commit hash, so a history rewrite invalidates it.
- Complements, does not replace, trufflehog (`secrets` job) and `pnpm bundle:scan`.

### dependency-review

- No job-level path filter and no error-swallowing flag: a skipped job is not `success` and would fail the Fast gate. Applicability is decided in the first step by `scripts/ci/dependency-review-applies.sh`.
- The diff is three-dot (`base...head`, the PR's own changes since the merge base) and NUL-separated, so later changes on main and non-ASCII paths are handled. A missing or malformed decision fails the job.
- Push, or no change to `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `package-lock.json`, `yarn.lock`, `.github/workflows/` or `.github/actions/`: the job logs "not applicable" and succeeds. A git error fails the job.
- Otherwise `actions/dependency-review-action` (pinned by commit SHA) runs with `fail-on-severity: high`; no `warn-only`, no PR comment.
- Free on public repositories and needs the dependency graph (on by default there; inferred, verify in Settings > Advanced Security).

### Tests

`tools/ci-security/workflow.test.ts` pins the job shape (needs, permissions, timeouts, SHA pins, checksum before extract, `--redact`, no `continue-on-error`, no `warn-only`) and runs the applicability script against temporary git repos.

### Follow-up

`pnpm credentials:check` and the hardcoded-string ESLint rule landed in PR #53, and the CI gate changes already run `credentials:check` in the `workspace` job after the export. Nothing is left to wire.

### Trust model and limits

- Both pull request steps run the BASE copy of `scripts/ci/gitleaks-pr-guard.sh` and `scripts/ci/dependency-review-applies.sh` (`git show $BASE_SHA:...`), so a PR cannot edit the script that judges it. The loaders fail closed when `BASE_SHA` is empty or not a commit; the PR copy runs only when the base commit resolves and the script is absent there (this PR, first introduction). Remove that fallback in a follow-up once the scripts are on main. the guard treats the new `scripts/ci/` files as a guarded change that needs the owner's head-SHA approval. Edits to `ci.yml` itself are not covered by this: they rely on governance review (`.github/workflows/` needs a recorded owner approval).
- gitleaks honors a `-diff` or `binary` attribute and then skips the file (verified with 8.30.1: a canary behind `-diff` exits 0). The scan step sets `GIT_ATTR_SOURCE` to the base commit so attributes come from the base, not the PR (verified: exit 1 with it). `.gitattributes` is also a guarded path. A binary file that never carried an attribute is still not text-scanned by gitleaks; `pnpm bundle:scan` and trufflehog are the other layers.
- An edited approval comment does not count (`updated_at` must equal `created_at`); the owner posts a fresh comment.
- `-m` diffs a merge commit against every parent, so if an approved inline allow directive ever lands on main, a later PR that merges main into itself shows it as added and needs approval again. That fails closed, not open.
