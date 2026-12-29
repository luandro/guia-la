# Intent: Skip RevEngine GHA cache export on `issue_comment`

## Problem
Every `/review` comment on a pull request runs `.github/workflows/review.yml` via `issue_comment`. On `issue_comment` events, GitHub Actions issues a read-only cache token, so `docker/build-push-action`'s unconditional `cache-to: type=gha,...` fails during `Build RevEngine image with Claude Code` with:

`ERROR: failed to build: failed to solve: failed to reserve cache: cache write denied: token has no writable scopes`

Observed in runs `52505612374` (PR #245), `52505726077` (PR #246), `52508148671` (PR #247), and `52508541678` (PR #248). By contrast, `workflow_dispatch` run `52409574803` (2026-12-28) succeeded at building and exporting the cache using the existing least-privilege `permissions: { contents: read, pull-requests: write }`.

## Outcome
`/review` (`issue_comment`) runs import the warm GHA cache (`cache-from`) without attempting a cache write, while `workflow_dispatch` runs continue warming the cache with `ignore-error=true`.

## Users
Repository maintainers, PR authors, and agents triggering `/review`.

## Constraints
- Do **not** widen `permissions:` to `actions: write`. Keep `{ contents: read, pull-requests: write }`.
- Keep `cache-from: type=gha,...` intact so `/review` reuses the cached RevEngine Docker layers.
- Scope change strictly to `.github/workflows/review.yml`, its workflow test (`tools/ci-security/review-workflow.test.ts`), feature docs, and evidence.
- `.github/workflows/review.yml` is a governance/workflow file (`docs/security/APPROVAL-LIST.md` item 9) and requires owner approval before merge.

## Out of scope
- `CLAUDE_CODE_OAUTH_TOKEN` hit its weekly limit on 2026-12-28 (`workflow_dispatch` run `52409574803`: `You've hit your weekly limit · resets Dec 31, 6pm (UTC)`). That is an account quota condition, not a workflow bug.
