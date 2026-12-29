# Plan: `node-forge` override (`^1.5.0`)

## Files that change
- `docs/features/node-forge-audit/{intent.md,spec.md,plan.md}`
- `pnpm-workspace.yaml`
- `pnpm-lock.yaml`
- `docs/evidence/2026-12/node-forge-audit/runs.txt`

## Order
1. Capture before `pnpm audit --prod --audit-level high` failure (exit 1, 2 high advisories).
2. Add `node-forge: ^1.5.0` override to `pnpm-workspace.yaml`.
3. Run `pnpm install` and inspect `git diff pnpm-lock.yaml` to ensure minimal lockfile change.
4. Run `pnpm audit --prod --audit-level high`, `pnpm why node-forge`, `pnpm deps:check`, and `VITEST_MAX_WORKERS=2 ./scripts/check.sh`.
5. Record verbatim evidence in `docs/evidence/2026-12/node-forge-audit/runs.txt`, commit, push, and open PR for owner / D-25(b) approval.

## Risks
- Transitive override changes `node-forge` from `1.4.3` to `1.5.0` for `@expo/cli` and `@expo/code-signing-certificates`. Mitigated by verifying `pnpm deps:check`, `pnpm export:web` (CI), and full `./scripts/check.sh`.
- Regenerating `pnpm-lock.yaml` with `pnpm install` also deduped `vite@8.3.8` (and its unused `rolldown@1.2.19` / `@emnapi/*` subdependencies) onto the existing `vite@7.3.8` already resolved in the workspace (`1 file changed, 32 insertions(+), 306 deletions(-)`). Recorded in `intent.md` and `spec.md` as an explicit side effect covered by owner / D-25(b) approval.
- Lockfile edits require owner approval or D-25(b) two-senior sign-off.
- Remove the override once upstream `@expo/cli` / `@expo/code-signing-certificates` require `node-forge >= 1.5.0`.

## Tests that prove it
- `pnpm audit --prod --audit-level high` (before exit 1 → after exit 0).
- `pnpm why node-forge`.
- `pnpm deps:check`.
- `./scripts/check.sh` (`check: OK`).
- GitHub Actions `Workspace checks` (including `Dependency audit (prod, high and above)`) and `Fast gate`.
