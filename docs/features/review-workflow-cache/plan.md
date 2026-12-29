# Plan: RevEngine GHA cache export gating

## Files that change
- `docs/features/review-workflow-cache/{intent.md,spec.md,plan.md}`
- `tools/ci-security/review-workflow.test.ts` (red test committed first)
- `.github/workflows/review.yml` (single-line `cache-to` change)
- `docs/evidence/2026-12/review-workflow-cache/runs.txt`

## Order
1. Commit docs and failing test in `tools/ci-security/review-workflow.test.ts` (red).
2. Confirm red run fails specifically on `cache-to`.
3. Update `.github/workflows/review.yml` line 176 (green).
4. Re-run `tools/ci-security/review-workflow.test.ts` and `NO_COLOR=1 VITEST_MAX_WORKERS=2 ./scripts/check.sh`.
5. Record verbatim RED, GREEN, and `check: OK` output in `docs/evidence/2026-12/review-workflow-cache/runs.txt`, commit, push, and open PR for owner approval (do not merge).

## Risks
- `issue_comment` runs cannot write new Docker layers when `REV_ENGINE_SHA` or `CLAUDE_CODE_VERSION` changes; a `workflow_dispatch` run refreshes the cache.
- Adding `actions: write` was rejected to preserve least privilege on `issue_comment`.
- Removing `cache-to` completely was rejected because `workflow_dispatch` cache export succeeded in run `52409574803` and keeps `/review` builds fast.
- Until 2026-12-31 18:00 UTC, live `/review` runs will still stop at the `Review` step due to the `CLAUDE_CODE_OAUTH_TOKEN` weekly usage limit observed in run `52409574803`.

## Tests that prove it
- `tools/ci-security/review-workflow.test.ts`: asserts least-privilege `permissions`, preserved `cache-from` (`type=gha`), and `cache-to` gated on `github.event_name == 'workflow_dispatch'` with `ignore-error=true`.
- GitHub Actions `CodeQL analyze (actions)` and `Docs checks` on the PR.
