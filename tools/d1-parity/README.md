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

## HTTP smoke of the real Worker entry

    pnpm test:workerd

Bundles `apps/api/src/index.ts` with esbuild (exact pin 0.28.2, already in the
lockfile through Vite; workerd cannot load TypeScript or extensionless
workspace imports), serves it in workerd with a local D1 (the repo migrations
plus a Cotijuba seed) and dummy Access bindings, then asserts over HTTP: every
public GET route in the route table answers 200 with its envelope and cache
class, an unknown destination is the 404 envelope, every admin route is 401
without a token and with garbage, valid place writes (POST and PATCH) without a
token or with a garbage one answer 401 and change no row, and a token that
would need the certs endpoint fails closed with 401 (outbound fetch is
intercepted, never sent). Offline, plain `node --test`, a few seconds.

Install note: `workerd` is declined in `allowBuilds` (pnpm-workspace.yaml).
Its install.js can download a binary from the npm registry when the platform
package is missing; the platform optional dependency already ships the binary
and the suite passes without the script. No release-age exclusion.

## The same Worker as a local API server

    node --import ./tools/d1-parity/ts-resolve.mjs tools/local-api/local-api.ts

The bundle, the Miniflare start and the migrations live in `local-worker.ts`
(Miniflare and esbuild resolve from this folder): `tools/local-api` starts the
same Worker the same way and stays up. It prints one ready line on stdout,
exits 0 on SIGTERM, and seeds labelled synthetic rows whose dates follow the
start time. The web E2E reaches it through `tools/story-server --local-api`
(`PLAYWRIGHT_LOCAL_API=1 pnpm e2e`).
