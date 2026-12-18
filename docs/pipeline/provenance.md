# Web preview provenance

Phase 04, PR 04-2. Each same-repository pull request gets one public,
non-production web preview of its static export, served from the Cloudflare
Worker `guia-la-preview`. Fork pull requests and Dependabot pull requests
get none.

## URL pattern

The preview name is `pr-<number>`, for example `pr-12`. The deploy step
runs `wrangler preview --name pr-12 --json` and takes `preview.urls[0]`
from its output; it never builds the URL itself. It accepts only an https
URL on a `*.workers.dev` host with no path, query, port or credentials, and
reports that URL to the job summary and to `GITHUB_OUTPUT` as `url=`.

## live-commit.json

The build job stamps the export before it is uploaded: stamp writes
`live-commit.json` containing `{"commit":"<head sha>"}`. After deploying,
the deploy step polls `<preview url>/live-commit.json` (no-store, up to
about 90 s plus one last attempt, 3 s apart) until it names the head SHA, then checks that
`<preview url>/en/places/` returns 200 with a body containing `<html`.
A preview still serving an older commit, or one that cannot be reached,
fails the job instead of
being reported as fresh.

## Artifact names, checksums and the live-commit record

PR 04-4 (`tools/web-preview/provenance.mjs`).

- **Naming.** Each artifact name embeds the head commit SHA and the
  profile. For web previews the profile is always `preview`, the only web
  deploy profile in Phase 04:
  - `web-export-<head sha>-preview` is the stamped export that build hands
    to deploy (1 day).
  - `web-preview-live-commit-<head sha>-preview-<attempt>` is the
    live-commit record (30 days).
- **Checksums.** After the stamp and before the bundle scan, build writes
  `SHA256SUMS` into the export. It has one GNU `sha256sum` line per file,
  hidden files included, sorted by path. `SHA256SUMS` does not list itself.
  The build fails on a symlink or on a path with a newline or backslash.
  Right after the download, deploy runs `provenance.mjs verify`. It fails
  on:
  - a changed file;
  - a missing file;
  - an extra file;
  - a malformed, duplicate or `..` line;
  - a `live-commit.json` that names another commit.

  The file is served with the preview, so anyone can check an export by
  hand:

  ```sh
  gh run download <run id> -n web-export-<sha>-preview -D export
  cd export && sha256sum --check --strict SHA256SUMS
  ```

  Every line must end in `OK`; with a non-English locale, set `LC_ALL=C`.
  This needs GNU coreutils `sha256sum`. On macOS, use `gsha256sum` or
  `shasum -a 256 -c`. The unit tests call GNU `sha256sum` too.
  For a live preview, compare `<preview url>/SHA256SUMS` with the
  `sums_sha256` of its record (`curl -s <url>/SHA256SUMS | sha256sum`).
- **Live-commit record.** After a successful deploy, the step "Write the
  live-commit record" verifies the checksums again. It then writes
  `live-commit-record.json` with these keys: `schema`, `pr`, `commit`,
  `profile`, `preview_url`, `artifact`, `artifact_digest` (the
  upload-artifact `sha256:` digest of the zip), `sums_sha256` (the digest
  of `SHA256SUMS`, which covers the deployed files), `run_url`,
  `run_attempt` and `recorded_at`. It also adds the same fields as a
  "Live commit" table to the job summary, and uploads the file as the
  record artifact. Every value is validated, and the step holds no token.
  The served `live-commit.json` (below) still names the commit; the record
  is the durable, per-deploy copy.

## Lifecycle

- Opened, pushed to, or reopened: the build job exports the head commit,
  stamps it, runs `pnpm bundle:scan` and `pnpm credentials:check`, and the
  deploy job updates preview `pr-<number>` in place. A failed build leaves
  the previous preview untouched, and the PR comment marks it stale with
  the failing SHA. A push to a PR with a merge conflict
  starts no workflow, so
  its preview keeps the old commit until the conflict is resolved.
- Closed (merged or not): the remove job deletes preview `pr-<number>`.
  A preview that does not exist is success, not an error. Remove has its
  own concurrency group per PR, so a late deploy cannot displace it.
  After a real delete it reads the PR again: a reopen during the delete
  fails the remove job instead of ending green.
- Daily sweep: GitHub runs no pull_request workflow for a PR with a
  merge conflict, so closing such a PR would leave its preview online.
  A daily sweep job therefore deletes previews of same-repository PRs
  closed in the last 14 days. The sweep is best effort: it covers the
  last 14 days; if it fails or is disabled for longer, a preview can
  stay. Manual recovery, run by the owner:
  `cd tools/web-preview && pnpm exec wrangler preview delete --name pr-<n>`.
  One failed delete does not stop the others, but the sweep job then
  fails with one line per failed PR.
- Publishing is gated by the `WEB_PREVIEW_ENABLED` repository variable.
  While it is not `true`, build and deploy skip (deploy checks the
  variable itself, so re-running only that job respects the switch).
  Turning the switch off stops publishing; previews of open PRs stay
  online until the PR closes. A deploy that already started can
  still publish, so check that no deploy is queued or running. Remove and the sweep still run; the
  sweep runs daily after merge even with the switch off, and if the
  token may not delete Previews, the sweep is red, and so is the remove
  job on close.

## PR comment

One comment per pull request, edited in place, never a second one
(PR 04-3, `tools/web-preview/pr-comment.mjs`). Its first line is the
marker `<!-- guia-la-web-preview -->`. The tool edits only a comment by
`github-actions[bot]` that starts with that marker, the lowest id if
there are several. A marker comment by anyone else is ignored. The comment
states one of these:

- **Updating**: written by `comment-pending` before build and deploy. It
  names the new head SHA. If a preview is known, it names the commit that
  preview serves and says it is not the pull request's head.
- **Current**: written by `comment` after a green build and deploy, with a
  valid `*.workers.dev` URL. It names the preview URL and the commit it
  serves.
- **Stale**: written by `comment` after the export or the deploy failed,
  or was cancelled or timed out at the current head (GitHub reports a
  `timeout-minutes` expiry as cancelled). It names the failing SHA and the
  stage. If an older preview is known, it names that preview's URL and
  the commit it serves, and says it is not the head.
- **Removed** or **Removal failed**: written by `comment-closed` after
  the remove job. A cancelled remove counts as a failed one.

The commit an updating, stale or removal-failed comment says the preview
serves is observed, not inferred. The tool reads
`<preview url>/live-commit.json` (no-store, no redirects, 10 s). If that
cannot be read, the comment says so and names no commit.

Every state except the two close states also lists:

- the workflow run;
- the web export artifact;
- the CI test report, if one exists when the comment is written. It is
  the `test-report-<sha>-<attempt>` artifact from the `e2e` job of
  `ci.yml`, taken from the newest `ci.yml` run for the PR head, at the
  highest attempt. On `pull_request`, `<sha>` in the name is GitHub's
  merge commit, not the head, so any full SHA is accepted inside that
  run;
- known limitations.

The last line keeps the last preview a deploy proved live, as
`<!-- web-preview-state: {"url":…,"commit":…} -->`. It is parsed strictly:
a URL that fails the `*.workers.dev` check or a malformed SHA counts as no
preview. A result run that turns obsolete after a green deploy still
records its preview in that line, and changes nothing else, while the PR
is open; it records nothing on a closed PR. The next run can then find
the URL. When no preview is recorded, the comment says so and that a
deploy it did not record may still be online. It never says that no
preview is online.

The comment holds fixed text, validated URLs, SHAs and numbers only. It
never holds an env value, a token, or PR-controlled text such as the title,
body or branch name.

The three comment jobs are the only jobs with `pull-requests: write`. They
also have `actions: read` for the test report lookup (`comment-closed`
does not). They:

- check out the default branch;
- install nothing;
- get no Cloudflare token;
- share one concurrency group per pull request.

Before writing, the tool re-reads the pull request. An updating or result
write needs the PR open at the run's head SHA. A close write needs the PR
closed. Otherwise the run is obsolete and leaves the comment to the newer
run. A skipped build (previews switched off) changes nothing. Fork and
Dependabot pull requests get no comment, like they get no preview.

The three jobs share one concurrency group with `cancel-in-progress:
false`. GitHub keeps only one pending job per group, so a newer run can
cancel an older run's pending comment job. That older run then shows a
cancelled job, which is expected. The newer run writes the comment, and
the PR re-read keeps the older one from overwriting it.

`pr-comment.mjs` and `preview.mjs` may import only `node:` modules and
`./preview.mjs`, because the comment jobs install nothing.
`tools/web-preview/imports.test.ts` enforces this.

## Trusted code and stale runs

- Build checks out the PR head and runs the app's code with no secret.
  Deploy, remove and the sweep check out the default branch instead:
  their tooling, `wrangler.jsonc` and bundle scan are trusted code, the
  downloaded export is data, and they restore no pnpm cache. A change to
  the preview tooling takes effect only after it is merged. Deploy
  re-runs the bundle scan on the downloaded export with its own env
  before deploying.
- Right before deploying or deleting, the tool re-reads the PR from the
  GitHub API. Deploy continues only if the PR is open at the head SHA it
  was built from; remove only if the PR is closed. Otherwise (or if the
  answer cannot be read) the run fails as obsolete and Wrangler is not
  called. After Wrangler ran, deploy reads the PR again, after the smoke
  checks and before it reports the URL: if the PR closed meanwhile it
  deletes the preview itself and fails as obsolete (or fails saying the
  preview may still be online if that delete fails); if it moved to
  another SHA it fails as obsolete without deleting, and the newer run
  updates the preview. That check is a preflight, not a lock: a push in
  the short gap after the last check can still leave a green result for
  the older commit, and the newer run then updates the preview or fails.
  A reopen during the sweep or a close delete can lose its preview: both
  read the PR again after a real delete and report a reopen as a failed
  job. Re-running an old run by hand can cancel a newer build or replace
  a newer deploy that is still waiting, and a PR closed and reopened at
  the same commit while a deploy finishes can leave that old run green
  without a preview until the reopened run deploys. Re-run all jobs of
  the latest run to recover in every case (the export artifact lives
  1 day).
- Smoke checks never follow redirects and time out after 10 s: a
  redirect or any status other than 200 is not a pass.

## Limits

- The PR comment is written by default-branch code, so a change to
  `pr-comment.mjs` takes effect only after merge; the pull request that
  first adds it gets no comment (its comment jobs fail).
- The test report link is looked up once, when the comment is written. If
  the CI E2E job finishes later, the comment does not link its report.
- The provenance tool runs from the default branch in deploy, like the
  preview tool. The pull request that adds it therefore fails at "Verify
  the export checksums" and deploys no preview. The first pull request
  after merge is the live check.
- Build runs `provenance.mjs checksums` from the PR head. After merge, an
  already-open pull request whose head has no `provenance.mjs` fails its
  build at "Record the export checksums" and gets no new preview. Merge
  `main` into that branch to fix it.
- The record and its upload run after the preview is verified live. If
  either fails, the deploy job turns red even though the preview serves
  the right commit. The live-commit check and the smoke checks already
  passed by then. Re-run the job to get the record.
- A green delete job does not prove the URL is gone: remove does not
  poll the URL after deleting.
- Anyone with write access can edit a workflow on a branch and so reach
  repository secrets. That residual risk stays; it is why the Cloudflare
  token is limited to this one preview Worker (`guia-la-preview`).

## Why Workers Previews, not Expo Hosting

The owner created the `guia-la-preview` Worker and a token scoped to it on
2026-12-16, so previews deploy to the same kind of target as production
will, with an explicit per-PR name that a later job can delete. Expo
Hosting previews are the documented fallback if Workers Previews do not
behave as described above; choosing them would need a separate Expo-side
link and would not give this explicit delete. One deploy target per
environment stays the rule: previews go only to this Worker, under their
`pr-<number>` names, and are labelled non-production in every summary.

## Worker setting

The Worker `guia-la-preview` must have Preview URLs enabled (Cloudflare
dashboard: the Worker, Settings, Domains & Routes). `preview_urls` in
`wrangler.jsonc` takes effect only on `wrangler deploy`, not on
`wrangler preview`. With the setting off, Wrangler creates the preview
without a URL and the deploy job fails with "wrangler preview output has no
preview url".

## Current state

The owner approved preview deploys on #110 and enabled them on 2026-12-16.
The first live deploy ran on #111 (run 49937364028): the first attempt
failed because Preview URLs were off; the second served the pull request's
commit at `https://pr-111-guia-la-preview.mangadl.workers.dev`. A push updated
it (run 49939490661), closing the pull request made the URL answer 404 (run
49939782426), and reopening brought it back (run 49939933068). The daily sweep
has not run yet.
