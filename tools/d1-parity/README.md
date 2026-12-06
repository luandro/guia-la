# @guia-la/d1-parity

Runs the shared D1 case set (`packages/testing/src/cases/`) against real
workerd D1 through miniflare (4.20260730.0, stable). The root Vitest 5 project
runs the same functions against the node:sqlite stand-in.

    pnpm test:parity

**Manual required-evidence gate; it is not run in CI.** A CI job needs a new
or edited workflow, which needs a recorded owner approval (see
docs/human-todo.md, Phase 07). Quote its passing output in PRs that change
migrations, isolation or write paths (docs/features/phase-07-api/plan.md).

Offline: no Cloudflare account and no network at run time. Miniflare gets
`cf: false` so it never fetches Cloudflare's `cf.json`; the run passes with
the network denied (`unshare -rn`, 2026-12-06). Each case gets a fresh
Miniflare with its state in a temp directory, removed afterwards. The runner
is plain `node --test`; it needs Node 22.18+ (type stripping).

It also runs the runtime cases (Belem timezone) inside the workerd isolate,
and checks the workerd column of the recorded divergences.
Differences: [DIFFERENCES.md](DIFFERENCES.md).

Install note: `workerd` is declined in `allowBuilds` (pnpm-workspace.yaml).
Its install.js can download a binary from the npm registry when the platform
package is missing; the platform optional dependency already ships the binary
and the suite passes without the script. No release-age exclusion.
