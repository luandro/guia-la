# Spec: `node-forge` override (`^1.5.0`)

## Requirements
1. `pnpm-workspace.yaml` adds `node-forge: ^1.5.0` under `overrides:` with a comment naming `GHSA-9qhm-wq3j-j774` and `GHSA-q5xr-2c22-5qfr`, matching the existing `plist: ^5.0.1` entry.
2. `pnpm-lock.yaml` is regenerated via `pnpm install` with `node-forge` upgraded to `1.5.0` and no unrelated package upgrades (allowing pnpm's peer dedupe of `vite@8.3.8` / `rolldown@1.2.19` / `@emnapi/*` onto the existing `vite@7.3.8` already resolved in the workspace).
3. `pnpm audit --prod --audit-level high` exits `0`.
4. `pnpm why node-forge` resolves only `node-forge@1.5.x`.
5. `pnpm deps:check` exits `0`.
6. `./scripts/check.sh` ends with bare `check: OK`.
