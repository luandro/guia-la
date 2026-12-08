# 10. Editor authentication

- **Decision register:** D-09
- **Status:** approved — by the owner on 2026-11-21: Cloudflare Access, configured with the `cf` CLI (cf-cli skill). A5 still validates the editor flow; magic link stays the fallback. Role scope confirmed by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Date:** 2026-11-21; role scope 2026-12-08
- **Deciders:** owner
- **Phase gate:** 07
- **Reversal cost:** not stated in the register; magic link stays the fallback
- **Related:** [decision register](../../planning/decisions.md); D-13a (no read accounts); D-13b (no visitor accounts); D-18 (accepted auth risks)

## Context

Editors must sign in; visitors must not. The register compares two ways to sign editors in.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Cloudflare Access (approved) | One-time PIN; no auth code in the app; JWT verified in the Worker | Tied to Cloudflare | A5 editor flow |
| Magic link stored in D1 (fallback) | Self-managed | Auth code handling in the app | A5 editor flow |

## Decision

Cloudflare Access, configured with the `cf` CLI (cf-cli skill). A5 still validates the editor flow; the magic link stays the fallback.

Guardrail: roles (`editor`, `admin`) are scoped to `destinationId`. The server checks roles on every write. Visitors never authenticate.

Role scope (owner, 2026-12-08): roles are per destination (the route's `:slug`), `editor` or `admin`. `requireRole` reads D1 on every request, with no cache, so a role change or a revocation applies to the next request.

## Evidence

The role scope is proved by `apps/api/test/auth/probe-*.test.ts` (PR TBD): a grant upgraded from editor to admin and then deleted changes the answer of the next request with the same Access token, and a write allowed by a grant is refused after the grant is deleted, leaving no row. The admin-only branch is proved in the same PR.

## Consequences

Visitors never authenticate. Editor writes are role-checked on the server, per destination, on every request.
