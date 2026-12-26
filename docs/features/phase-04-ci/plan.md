# Plan: Phase 04 CI on free tiers

Spec: [spec.md](spec.md). The PR units and dependencies follow the phase task
breakdown; proposed file names may change with the implementation
([phase-04.md:34-44,68-87](../../../planning/src/phases/phase-04.md#L34)).

## Owner decisions

The owner settled the open decisions on 2026-12-01; they are recorded as
D-16 ([decisions.md](../../../planning/decisions.md)). In short: weekly or
manual native builds per D-08; Android device and iOS simulator builds; the
fast gate becomes required after three green PRs; a $0 ceiling with an 80%
alert as a `budget` GitHub issue; Cloudflare Workers previews on the
`luandro` account if task 2 verifies them, else Expo Hosting; a free Expo
organization; and a standing approval for Phase 04 workflow PRs that both
seniors approve.

Still owner actions, each at the point a PR needs it:

- if Workers are used, create a Cloudflare API token and add it to the GitHub
  Actions secrets (`EXPO_TOKEN` was added on 2026-12-12; the app was linked to
  `@luandro/guiala` in #96, so no Expo organization or repo link is needed);
- change branch protection to make the fast gate required;
- approve any deploy, account linkage or paid plan.

## Files and order of work

Each row describes a PR. Workflow edits are governance and need recorded owner
approval before merge. Any deploy, secret or linkage also needs approval before
that action. Dependencies below follow the task table; 04a precedes later claims
of CI evidence. TDD means commit a failing behavior test first, then fix and
quote red and green output. Do not weaken failing tests
([phase-04.md:68-86](../../../planning/src/phases/phase-04.md#L68),
[decisions.md:121-126](../../../planning/decisions.md#L121),
[APPROVAL-LIST.md:18-21](../../security/APPROVAL-LIST.md#L18)).

| PR | Depends on; proposed files and work | Governance and decisions before work | Evidence and risk |
| --- | --- | --- | --- |
| 04-1 | Phase 02; `.github/workflows/ci.yml` or fast-gate workflow, gate tests and supporting scripts. Close the task 1 gaps; assess Phase 03 visual and app a11y as non-required first. | Yes. Check owner direction on required-check configuration; approve workflow before merge. | Real PR and clean checkout; red-test each named security/i18n gate, record green commands, syntax check and required-check status. Risk: a green optional job allows merge while the gate is red. [phase-04.md:72,191-207,213-215](../../../planning/src/phases/phase-04.md#L72) |
| 04-2 | 04-1; `.github/workflows/web-preview.yml`, preview scripts and `docs/pipeline/provenance.md`. | Yes. Provider, account, deploy and any secrets need approval before those actions. | Verify URL serves the PR export, updates on push and returns gone on close. Test failed export and cancellation. Risk: stale or half-deployed preview. [phase-04.md:73,110-114,154-175](../../../planning/src/phases/phase-04.md#L73) |
| 04-3 | 04-2; preview workflow, comment automation and tests. | Yes. Owner approves workflow; deploy and secret approvals from 04-2 apply. | Real PR comment has current SHA, links and limitations; re-push updates it and failure marks stale. Risk: reviewer sees an old SHA. [phase-04.md:74,110-114,144](../../../planning/src/phases/phase-04.md#L74) |
| 04-4 | 04-2; preview workflow, provenance scripts/tests and `docs/pipeline/provenance.md`. | Yes. Owner approves workflow; deploy approval applies. | Compare artifact name and checksum with `sha256sum`; check live-commit file and summary against head. Risk: wrong artifact attribution. [phase-04.md:75,145,158-159](../../../planning/src/phases/phase-04.md#L75) |
| 04-5 | 04-2; gate workflow, bundle scan script and tests. | Yes. Owner approves workflow; approval applies before any preview deployment. | Plant a non-secret canary, show failure naming its file, remove it and show green. Keep secret values out of evidence. Risk: a scan misses a leak. [phase-04.md:76,120-133,189-195](../../../planning/src/phases/phase-04.md#L76) |
| 04-6 | 04-1; `eas.json`, `.eas/workflows/*.yml`, credential inventory and any GitHub workflow. | Governance if `.github/workflows/` changes. Approve Expo linkage and secrets before those actions; approve workflow before merge. | Validate profiles and definitions; document names and locations only. Show missing credentials fail closed. Risk: credentials or setup block builds. [phase-04.md:66,77,147,193](../../../planning/src/phases/phase-04.md#L66) |
| 04-7 | 04-6; `.github/workflows/native-builds.yml`, trigger tests and native workflow definitions. | Yes. Approve workflow; linkage, credentials and owner-set ceiling precede native runs. | Show UI-only PR triggers no native build and native path triggers one without label; check the label policy and the weekly or manual cadence from D-08 and D-16 ([decisions.md](../../../planning/decisions.md)). Record one build per platform or exact blocker. Risk: quota exhaustion and queue delay. [phase-04.md:78,191-193,199,224-226](../../../planning/src/phases/phase-04.md#L78) |
| 04-8 | 04-6; `docs/pipeline/budget.md` and alert configuration if needed. | Governance if workflow changes. Owner sets ceiling and alert channel; approve any cloud resource or linkage before action. | Record verified allowances, 80% alert, ceiling and first actuals when available; demonstrate configured alert. Risk: historical limits differ from current account. [phase-04.md:79,85-86,149,209](../../../planning/src/phases/phase-04.md#L79) |
| 04-9 | 04-7; simulator strategy note under `docs/pipeline/`. | Non-governance unless governance files change. No simulator provider activation without applicable owner approval. | Attach available S12/S13 measurements and costs; hand choice to Phase 05. Risk: measurements unavailable; record that gap. [phase-04.md:80,138,249-251](../../../planning/src/phases/phase-04.md#L80) |
| 04-10 | 04-7; native workflows, evidence upload configuration and retention documentation. | Yes if GitHub workflow changes. Approve workflow and any deploy, resource or secrets before action. | Inspect retained logs, produced screenshots and checksums; verify retention and redact sensitive data. Risk: logs or Atlas leak secrets. [phase-04.md:81,121,151,227](../../../planning/src/phases/phase-04.md#L81) |

## PR 04-1 notes

- `ci.yml` gains a `Fast gate` job that needs the secret scan, docs and
  workspace jobs and fails unless all three succeeded, so a skipped or
  cancelled job cannot pass. It is the one check branch protection should
  require. Per D-16 the owner makes it required after three consecutive
  green PRs; changing branch protection is an owner action.
- The existing non-required a11y job now also runs `pnpm export:web` and
  `pnpm a11y:app`. A new non-required `Visual baselines` job runs
  `scripts/visual.sh` on the runner's rootful Docker and uploads the diff
  images on failure.
- CodeQL analyzes `javascript-typescript` as well as `actions`, on every PR
  and push to `main`, as the `codeql` job in `ci.yml`; the Fast gate needs
  it, so a skipped, cancelled or failed analysis fails the gate. The gate
  checks that the analysis ran; an alert does not fail the job.
  `codeql.yml` keeps only the weekly schedule and manual dispatch.
- Already covered before this PR: typecheck, lint, unit tests, web export,
  full-history trufflehog, i18n completeness, dependency audit, pnpm cache
  and concurrency cancellation.

## Gate changes (2026-12-08)

The owner decided these in a governance PR that edits `.github/workflows/`:

- **D1 parity in CI.** `pnpm test:parity` is a step in the workspace job,
  after the web export. It runs on every push to `main`, and on a pull request
  only when the diff touches `packages/db/**`, any `*.sql`,
  `packages/testing/**`, `tools/d1-parity/**`, `apps/api/**`, `.nvmrc`,
  `pnpm-lock.yaml`, `pnpm-workspace.yaml` (workerd's `allowBuilds` entry),
  `.github/workflows/ci.yml`, `.github/workflows/scheduled.yml` or a
  `package.json` whose `dependencies`, `devDependencies`,
  `optionalDependencies` or `peerDependencies` has a `workerd`, `miniflare`
  or `wrangler` key (checked in both the base and the head with `jq`; a
  missing file has no keys and a parse failure runs parity with a warning).
  A `Changed paths` step fetches the PR base SHA (passed through `env`, never
  interpolated into the script), diffs NUL-separated names, and sets
  `parity` and `deps` outputs. If the base cannot be fetched or diffed, both
  gates run: a skipped gate is the worse failure. This replaces the manual
  required-evidence only.
- **Expo pin check stays per-PR, path-filtered.** `pnpm deps:check` no longer
  runs on every PR: only when a `package.json`, `pnpm-lock.yaml` or
  `pnpm-workspace.yaml` changed. It still runs on every push to `main`.
  Expo patch releases can break `expo install --check` with no local change,
  so `scheduled.yml` also runs it daily on `main`.
- **No-credential check in CI.** `pnpm credentials:check` runs in the
  workspace job right after `pnpm s1`, because `tools/no-credential-check`
  scans the exported HTML under `apps/app/dist` and exits 2 when there is no
  export. A finding (exit 1) or no export (exit 2) fails the job (D-13a,
  D-13b).
- **Scheduled workflow.** `.github/workflows/scheduled.yml` runs weekly on
  `main`: `pnpm test:parity` and `pnpm backup:drill:demo` (the latter arrived
  with PR #77, branch `p07-10`); and daily: `pnpm deps:check`. Job-level `if`
  on `github.event.schedule` selects the job; `workflow_dispatch` runs both.
  It has `contents: read`, pinned action SHAs from `ci.yml`, and a timeout per
  job. `.nvmrc` (Node 24) satisfies the Node 22.18+ that
  `tools/d1-parity/README.md` needs.

## PR 04-5 notes

- `tools/bundle-scan/` scans `apps/app/dist` in the same workspace-job step
  as `pnpm s1` (so both see one env), and the Fast gate fails on a hit. It flags known token shapes
  (AWS, GitHub, Slack, Anthropic, OpenAI, Stripe, Google, PEM private keys,
  JWTs, URLs with a password), inline source maps, a `GUIALA_CANARY_` test
  string, the raw or JSON-escaped value of any secret env var (process env
  plus the `apps/app` dotenv files Expo loads; an `EXPO_PUBLIC_*` value is
  exempt only when it is a Google key or a JWT whose role claim is exactly
  `anon`), and any source map, `.env` or Atlas file. Files are classified by
  content (UTF-16 by BOM), not extension. It prints file, line, column and
  rule, never the value. Canary demo: CI run 46720870537 (PR #38 comment).
- Diverges from the table: it needs only the export that 04-1's gate already
  builds, not the 04-2 preview, so it lands before 04-2. Any preview deploy
  must run after this scan.

## PR 04-6 notes

- `apps/app/eas.json` gains `development-simulator` and `preview-simulator`
  (iOS simulator builds, no Apple account) and an APK `preview` for Android
  devices, per D-16.
- `apps/app/.eas/workflows/build-{development,preview}.yml` are manual-only
  (no `on`): Expo Workflows schedules need a paid plan, and push or PR
  triggers need repo linkage and would build per PR. The native trigger
  policy goes in the GitHub Actions workflow of 04-7.
- `docs/pipeline/credentials.md` is the names-only credential inventory.
  `scripts/require-env.sh` fails closed on a missing secret name.
- `tools/eas-config/` tests pin profile env to the app config enums, forbid
  secret-named env keys and per-PR or scheduled Workflows triggers, and
  check that every Workflows job names a defined profile.

## PR 04-7 notes

- `.github/workflows/native-builds.yml` runs only on the `native` PR label, a
  native path change, a weekly Monday 05:17 UTC schedule and a manual
  `workflow_dispatch` with a `platform` choice (`all`, `android`, `ios`). No
  push, no nightly, no `pull_request_target`.
- `tools/native-trigger/decide.mjs` holds the policy as a pure `decide()`
  function plus a CLI mode that appends `build` and `reason` to
  `GITHUB_OUTPUT`, so the rule order is testable without Actions: schedule,
  dispatch, fork rejection, the label, then the path filter.
- `tools/native-trigger/changed-files.mjs` computes the files this event
  changed; the decide step receives the SHAs as env vars instead of a shell
  heredoc. `opened` and `reopened` use the PR `base...head` range.
  `synchronize` uses the intersection of `before..after` and `base...after`,
  so merging main into the branch does not count the files main changed, and
  a labelled PR does not rebuild on every later push. If the pushed-from
  commit is gone and origin cannot supply it (rewritten history), the policy
  declines to build and says to apply the native label.
- Git runs with `-c core.quotePath=false diff --no-renames --name-only -z`
  and the output splits on NUL. `--no-renames` reports a rename as the old
  path deleted plus the new one added, so renaming a native file away still
  shows the native path; raw paths mean a non-ASCII name such as
  `apps/app/plugins/ação.ts` matches the path filter instead of arriving
  octal escaped. A non-zero git diff status returns null, not an empty list:
  an unknown range is "changed files unavailable" for `opened` and
  `reopened` too, and the policy then declines to build.
- Opening a PR that already carries the `native` label skips the `opened`
  event: GitHub sends `labeled` right after, and building both would spend
  two builds. `reopened` is not skipped, because no `labeled` event fires on
  reopen: a reopened label PR builds whatever its diff, and an unknown diff
  does not veto the label there.
- A closed pull request never builds, whatever the action or path: a label
  can be applied after the PR closes, and the workflow listens to `labeled`.
  The policy reads `PR_STATE` (`github.event.pull_request.state`).
- `NATIVE_PATH_PATTERNS` covers `eas.json`, the app config, `app.json`, the
  app `package.json`, `metro.config.js`, `tsconfig.json`, the exact assets
  `app.config.ts` references for native builds (the icon, the
  `assets/expo.icon` iOS icon directory, the Android adaptive icon
  foreground, background and monochrome images, and `splash-icon.png`),
  `.eas/`, `plugins/`, `android/` and `ios/` under `apps/app`. The web
  favicon and the unreferenced template images are absent: changing them
  never changes the native artifact. A test reads `app.config.ts`, extracts
  every `./assets/...` reference except the favicon and asserts each is
  covered, so an added native image fails before it silently stops
  triggering builds. `apps/app/src/**` is absent by design: a UI-only PR
  never builds natively. `pnpm-lock.yaml` is absent too: every tools or
  Dependabot bump would spend two builds, the weekly schedule catches
  lockfile-only native changes within a week, and the native label covers
  urgent ones.
- The build job matrix is `android` with profile `development` and `ios` with
  `development-simulator`, and it comes from the decide job: `decide.mjs`
  writes `matrix={"include":[...]}` with `build` and `reason`, the decide job
  publishes it, and the build job expands it with
  `fromJSON(needs.decide.outputs.matrix)`. A manual dispatch of `android` or
  `ios` yields that one leg; `all` and every other building event yield both.
  There is no per-step `RUN_LEG` gate any more: the selected legs are the
  only legs that exist, so every step runs.
- Budget math: each trigger spends one Android and one iOS simulator build,
  so the 15 + 15 monthly free allowance holds about 15 triggers. The weekly
  schedule alone uses 4 or 5 of each per month (a month can have five
  Mondays); the label and the path filter share the remaining 10 or 11.
- Concurrency lives on the build job, not the workflow:
  `native-build-<ref>-<platform>` with `cancel-in-progress: false`. A started
  EAS build is billed either way; a pending one may be replaced by a newer
  one, which then builds the newer commit. Skipped decide-only runs never
  enter the group.
- The first run step of the build job is `scripts/require-env.sh EXPO_TOKEN`.
  When this PR landed, neither `EXPO_TOKEN` nor `extra.eas.projectId` existed,
  so a triggered build failed closed with a message naming the missing secret.
  The token was added on 2026-12-12 and the project link came with #96, so
  builds now run ([credentials.md](../../pipeline/credentials.md)).
- `--no-wait` means a green build job says the EAS build was submitted, not
  that it succeeded. A failed submit fails the job; a build that fails on
  EAS does not. Check the EAS dashboard for the result.
- `tools/native-trigger/decide.test.ts` pins every rule and the CLI contract;
  `tools/native-trigger/workflow.test.ts` pins the YAML (SHA-pinned actions,
  no inline expressions in `run`, `contents: read`, a timeout per job).
  `actionlint .github/workflows/native-builds.yml` is the syntax gate.

## PR 04-2 notes

- `.github/workflows/web-preview.yml` deploys one Cloudflare Workers
  Preview per same-repository PR, named `pr-<number>` on the
  `guia-la-preview` Worker. Opened, synchronize and reopened build and
  deploy; closed deletes, and a daily sweep job deletes previews of PRs
  closed in the last 14 days. The sweep is best effort: it covers the
  last 14 days; if it fails or is disabled for longer, a preview can
  stay. Manual recovery, run by the owner:
  `cd tools/web-preview && pnpm exec wrangler preview delete --name pr-<n>`.
  GitHub runs no pull_request workflow for a PR with a merge conflict,
  so closing one starts no remove job (the sweep covers it within
  14 days), and a push to such a PR starts no workflow, so
  its preview keeps the old commit until the conflict is resolved.
  Fork PRs and Dependabot-authored PRs never run a PR job, so no job
  there sees a secret.
- Publishing needs the repository variable `WEB_PREVIEW_ENABLED=true`,
  which the owner sets to approve preview deploys. Until then build and
  deploy skip, and deploy checks the switch itself so re-running only
  that job respects it. Turning the switch off stops publishing;
  previews of open PRs stay online until the PR closes. A deploy that
  already started can still publish. The remove and
  sweep jobs do not check the switch; the sweep runs daily after merge
  even with the switch off, and if the token may not delete Previews,
  the sweep is red and so is the remove job on close.
- Build and deploy are separate jobs. Build checks out the PR head, runs
  the app's export code, stamps `live-commit.json`, runs
  `pnpm bundle:scan` and `pnpm credentials:check`, holds no secret, and
  uploads the export (hidden files included, 1 day) for deploy. Deploy,
  remove and sweep check out the default branch instead (trusted
  tooling, `wrangler.jsonc` and bundle scan; the artifact is data) and
  restore no pnpm cache. Deploy re-runs `bundle-scan.mjs` on the
  downloaded export with its own env before deploying, and only the
  named steps carry `CLOUDFLARE_API_TOKEN` (plus `github.token` only on
  the step that re-reads the PR). Right before Wrangler runs, the tool
  re-reads the PR from the GitHub API: deploy continues only if it is
  open at the built SHA, remove only if closed; otherwise, or when the
  answer is unreadable, the run fails as obsolete and Wrangler is never
  called. After Wrangler ran, deploy reads the PR again, after the smoke
  checks and before it reports the URL: a PR closed meanwhile has its
  preview deleted by that run and fails as obsolete (or fails saying the
  preview may still be online if the delete fails), a PR moved to
  another SHA fails as obsolete without a delete (the newer run updates
  the preview), and an unreadable answer fails. That check is a
  preflight, not a lock: a push in the short gap after the last check
  can still leave a green result for the older commit, and the newer run
  then updates the preview or fails. A reopen during the sweep or a
  close delete can lose its preview: the sweep and the remove command
  read the PR again after a real delete, so the job fails instead of
  ending green. Re-running an old run by hand can cancel a newer build
  or replace a newer deploy that is still waiting, and a PR closed and
  reopened at the same commit while a deploy finishes can leave that old
  run green without a preview until the reopened run deploys. Re-run all
  jobs of the latest run to recover in every case (the export artifact
  lives 1 day). Deploy and remove have separate concurrency
  groups per PR, so a late deploy cannot displace a pending remove.
  `tools/web-preview/preview.mjs` polls `live-commit.json` until
  the preview names the head SHA and checks `/en/places/` before
  reporting the URL; smoke checks never follow redirects, time out after
  10 s, and a stale, redirecting or unreachable preview fails instead of
  passing. A change to the preview tooling takes effect only after it is
  merged.
- Limits: there is no automatic stale marker until PR 04-3; a green
  delete job does not prove the URL is gone (remove does not poll it);
  and anyone with write access can edit a workflow on a branch and so
  reach repository secrets, which is why the token is limited to this
  one preview Worker.
- `tools/web-preview/` pins wrangler 4.173.1 (exact) and holds
  `wrangler.jsonc` (static assets only, `previews` empty, no bindings).
  The owner created the Worker, the Editor-scoped token secret and the
  `CLOUDFLARE_ACCOUNT_ID` variable on 2026-12-16
  ([credentials.md](../../pipeline/credentials.md)).
- Live behaviour is not yet checked: no deploy ran from this workflow in
  this PR. The first enabled run after the owner sets the switch is the
  check that the URL serves the export, updates on push, and is gone on
  close ([provenance.md](../../pipeline/provenance.md)).

## PR 04-3a notes (staged rollout)

- 04-3 ships in two PRs. The comment jobs check out the default branch, so
  a PR that adds `tools/web-preview/pr-comment.mjs` and wires it at once
  fails its own comment jobs. #126 had both and is superseded.
  - 04-3a (this PR) holds the tool and its tests only. It changes no
    workflow.
  - The wiring PR comes after 04-3a and 04-4a merge. It adds the comment
    jobs, which run `pr-comment.mjs sync`, and its own run is the live
    check.
- Design change from review: the comment is derived from observed state,
  not from the job results of the run that invokes it.
  - The tool reads the PR, the newest Web preview run for the PR head and
    that run's build, deploy and delete jobs.
  - It reads the commit the preview serves from `live-commit.json`.
  - It renders from that, skips the write when nothing changed, and
    re-reads the PR just before writing.
  - So every comment job, in any arrival order, writes the same text for
    the current head. A displaced or cancelled job loses nothing, because
    the next job derives the same state.
  - A partial rerun still lists the reused jobs: GitHub returned the build
    job with the new attempt's number for run 50328780134, attempts 2 and 3.
- Round 1 review changes:
  - Runs are scoped to the PR. Test-report runs count only when the CI run
    is a `pull_request` event whose `pull_requests` has exactly one entry
    naming this PR; a run that cannot be attributed to one PR gives no report
    link. Preview runs use the run name instead (see Round 4).
  - The preview URL is deterministic, built from the PR number and the
    `PREVIEW_SUBDOMAIN` setting:
    `https://pr-<n>-guia-la-preview.<subdomain>.workers.dev`. No hint and
    no cached value can replace it, and the hidden state line is gone.
  - The workflow-run link names the observed run and attempt, so every
    caller writes the same body byte for byte.
- Round 2 review changes:
  - Test reports are scoped to the PR: a CI run counts only when it is a
    `pull_request` event whose `pull_requests` has exactly one entry naming
    this PR; a run that cannot be attributed to one PR gives no report link
    (preview runs use the run name instead).
  - An unreadable preview after a green deploy is reported once, as "could
    not be read, so this head is not confirmed". The body says "does not
    serve this head" only when a served commit was read and differs.
  - Jobs are read for the observed attempt
    (`/actions/runs/<id>/attempts/<n>/jobs`), so the run link and the job
    results always describe the same attempt.
- Round 4 review changes:
  - A preview run belongs to a PR only when its run name is exactly
    `Web preview #<n>`. Branch, commit and `pull_requests` can match two
    PRs, and GitHub empties `pull_requests` once a PR closes.
  - Required for the wiring PR: `web-preview.yml` sets `run-name` to
    `Web preview #<n>` for pull request events and to another name for the
    schedule. Until then the tool finds no run.
  - A test report is linked only when its CI run names exactly this PR;
    otherwise the link is omitted.
- Required for the wiring PR (04-3b): every job that runs `pr-comment.mjs
  sync` must share one per-PR concurrency group, for example
  `group: web-preview-comment-${{ github.event.pull_request.number }}`
  with `cancel-in-progress: false`. Re-reading the PR before the write is a
  preflight check, not mutual exclusion. Without the group, two syncs that
  overlap can write in the wrong order or create two sticky comments.

## PR 04-4a notes (staged rollout)

- 04-4 ships in two PRs so that no PR runs a trusted tool that `main` does
  not have yet. The deploy job checks out the default branch, so a PR that
  adds the tool and wires it at once cannot pass its own checks. #127 had
  both and is superseded.
  - 04-4a (this PR) adds `tools/web-preview/provenance.mjs` and its tests
    only. It changes no workflow.
  - The wiring PR comes after 04-4a and 04-3a merge. It changes
    `web-preview.yml` and documents the scheme in `provenance.md`, and its
    own preview run is the live check.
- Changes since #127, from review:
  - The export name carries the run attempt:
    `web-export-<sha>-preview-<attempt>`.
  - The record stores the real artifact id and its URL, so it names exactly
    the zip that deploy downloaded.
  - verify walks and vets the tree before it reads `SHA256SUMS`. A
    symlinked manifest, a symlinked root and a FIFO manifest are all
    refused.
- Round 1 review changes:
  - Trailing separators are stripped from the export root before it is
    checked, so `link/` cannot bypass the symlink check.
  - The record takes the build attempt (`BUILD_RUN_ATTEMPT`) separately
    from the attempt that writes it. A deploy-only re-run reuses the build
    artifact and still records correctly.
  - The verifier applies the writer's path rules: no newline, carriage
    return or backslash.
- Rounds 3 and 4 review changes:
  - The export root is normalized with `path.resolve` before the symlink
    check, so `link/.` and `link/sub/..` are refused too.
  - Writer and verifier share one check of the export: every path is plain
    and relative, every name is valid UTF-8, and `index.html` is a regular
    file.
- Round 5 review changes:
  - A root whose `..` crosses a symlink is refused as ambiguous.
  - The writer replaces an existing `SHA256SUMS` instead of writing through
    it, so a hard link cannot change an export file.
  - Error messages quote names from the export, so a name cannot start a
    line of its own in the CI log.
- The branch history is rebuilt so the final tests land red before the
  tool. The tool and its tests are not on `main` yet.

## Tests that prove it

Run `./scripts/check.sh` for docs, the relevant local gate commands and workflow
syntax checks. Use real PR evidence for required checks and preview lifecycle.
Use the phase's positive and negative cases, including missing secrets and a
canary. Record exit codes and redacted output. The human checks the Android
artifact checksum and queue actuals. Do not report a cloud run as passed without
a run ([phase-04.md:154-175,177-195](../../../planning/src/phases/phase-04.md#L154)).

## Risks and riskiest step

The riskiest step is a real preview deploy: stale output or a secret leak can
mislead reviewers or expose a credential. Stop and notify the owner on a leak;
rotation needs owner approval. Check the selected host before relying on its
URL. Native queues, iOS credentials and free-tier allowances can block or delay
04b. Record the blocker and actual costs; do not activate a paid plan
([phase-04.md:213-234](../../../planning/src/phases/phase-04.md#L213),
[APPROVAL-LIST.md:11,14](../../security/APPROVAL-LIST.md#L11)).

## Rejected options

Per-PR native builds, multiple deploy targets for one environment, production
deploys and paid plans are outside this phase's guardrails. Simulator placement
is deferred to Phase 05, not settled here
([phase-04.md:83-87,125-138](../../../planning/src/phases/phase-04.md#L83)).

## PR 04-8 notes

- `docs/pipeline/budget.md` records the $0 ceiling (D-16), the free
  allowances verified on 2026-12-01 with sources, and the first actuals.
- The 80% alert is `.github/workflows/budget-alert.yml`, which runs daily and on
  manual dispatch (dry run by default). It runs `tools/budget-alert/budget.mjs`,
  which counts this month's submitted Native builds jobs per platform from the
  Actions API. At 12 of 15 it opens one `budget` issue per month. It comments
  again only when the counts change, and it fails closed when the API cannot be
  read. Builds are dated by the submit step's completion time, every re-run
  attempt counts (`filter=all`), and a closed monthly issue is not recreated.
- Diverges from the table: the count is a lower bound from Actions history,
  not EAS usage, because reading EAS needs `EXPO_TOKEN` (owner action). The
  preview-host request alert waits for 04-2 to pick a host.
- Demonstration: unit tests drive every alert branch with a fake `gh`. A live
  alert needs builds, and none can run before `EXPO_TOKEN` exists. After merge,
  a manual dry run records the count.

## PR 04-9 notes

- `docs/pipeline/simulators.md` compares the options for native E2E:
  - Expo cloud simulators and Maestro jobs are not on the Free plan.
  - GitHub Actions emulator and simulator: $0 on a public repository.
  - Local only.
- It records S12 and S13 as not measured. S12 waits on `EXPO_TOKEN`; S13 waits
  on Phase 05's first Maestro flow. It says how Phase 05 measures both and
  leaves the decision to Phase 05.

## PR 04-10 notes

- The submit step of `native-builds.yml` now uses `--json`.
  `tools/native-evidence/evidence.mjs` writes an allowlisted evidence record,
  appends a job-summary table and fails closed on a mismatched build. The
  workflow uploads the record as `native-build-evidence-<platform>-<sha>-<attempt>`
  and keeps it for 30 days.
- `docs/pipeline/retention.md` records the retention of every artifact and log.
- Diverges from the table: there is no binary checksum yet, because builds run
  with `--no-wait` and none can run before `EXPO_TOKEN` exists. The doc
  records the manual checksum step and finished-build log collection as the
  first follow-ups, so task 10 stays partly open. Not demonstrated live, for
  the same reason. A build whose commit differs from the workflow's fails the
  job.
