# @guia-la/d1-parity

Runs the shared D1 case set (`packages/testing/src/cases/`) against real
workerd D1 through miniflare (4.20260730.0, stable). The root Vitest 5 project
runs the same functions against the node:sqlite stand-in.

    pnpm test:parity

Offline: no Cloudflare account and no network at run time. Each case gets a
fresh Miniflare with its state in a temp directory, removed afterwards. The
runner is plain `node --test`; it needs Node 22.18+ (type stripping).
Required PR evidence for migrations, isolation and write paths (see
docs/features/phase-07-api/plan.md). Differences: [DIFFERENCES.md](DIFFERENCES.md).

Install note: `workerd` is in `allowBuilds` (pnpm-workspace.yaml); its
postinstall only validates the prebuilt binary. No release-age exclusion.
