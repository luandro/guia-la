# Intent: Override `node-forge` to `^1.5.0` to resolve high audit advisories

## Problem
`pnpm audit --prod --audit-level high` started failing repo-wide on 2026-12-28 (blocking `Workspace checks` and `Fast gate` across all open PRs) due to two high-severity advisories against transitive `node-forge@1.4.3` reached through `expo@58.1.5 > @expo/cli@58.1.27`:

- `GHSA-9qhm-wq3j-j774` (`>=1.4.3 <1.5.0`, patched `>=1.5.0`): Forge: Host name check of `forge.http` ignores the names in `subjectAltName`
- `GHSA-q5xr-2c22-5qfr` (`<=1.4.5`, patched `>=1.4.6`): Forge: Certificates can be changed without invalidating their signature through a misplaced `"="` in base64 data

## Outcome
Force `node-forge` to `^1.5.0` via `pnpm-workspace.yaml` `overrides:` (following the existing `plist: ^5.0.1` precedent) so `pnpm audit --prod --audit-level high`, `pnpm deps:check`, and CI `Workspace checks` / `Fast gate` pass again across the repository.

## Users
All contributors, CI pipelines, and maintainers of `guia-la`.

## Constraints
- Dependency/lockfile changes are on the D-24 stop list and require owner approval (or two-senior agreement under D-25(b)).
- Keep the override minimal: only `node-forge: ^1.5.0`, with no unrelated package upgrades (`pnpm install` also dedupes the duplicate `vite@8.3.8` / `rolldown@1.2.19` / `@emnapi/*` graph onto the existing `vite@7.3.8` already in the lockfile).
- Confirm `pnpm deps:check` (Expo pin check) and full `./scripts/check.sh` remain green.
