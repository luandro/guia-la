# 05. Backend

- **Decision register:** D-04
- **Status:** approved — accepted by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges. Staging CPU-time and D1-limit measurements remain pending follow-ups
- **Date:** 2026-11-21 (proposed); accepted 2026-12-08
- **Deciders:** owner
- **Phase gate:** 07
- **Reversal cost:** medium if all access goes through the repository layer
- **Related:** [decision register](../../planning/decisions.md); D-08 (CI and build budget); D-23 (Cloudflare plan flag)

## Context

The pilot needs managed compute and storage at low cost. It runs on free tiers per D-08 (approved). D1 Free: about 500 MB per database, 7-day Time Travel, daily row read/write caps (inferred — verify in Phase 04). Workers Paid ($5/mo) would raise this to 10 GB/DB and 30-day Time Travel. R2 has free egress but needs a payment method on the account [research/backend-stores-starters.md §1](../../planning/research/backend-stores-starters.md).

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Workers + Hono + D1 (Drizzle) + R2 (accepted) | Low cost; one platform | D1 limits | workerd parity; HTTP smoke; staging measurements |
| Neon/Supabase via Hyperdrive | RLS; PostGIS | +$15–25/mo | — |

## Decision

Cloudflare Workers + Hono + D1 with Drizzle, and R2 for objects.

Guardrails: one tenant-scoped repository layer. No FTS5 or R*Tree virtual tables in the primary DB (they block `d1 export`). Nightly export to R2. Pinned Drizzle version.

## Evidence

Offline workerd D1 parity, 36 of 36 cases (`pnpm test:parity`, 07-12 round 9), and unit 07-13 (PR TBD), the workerd HTTP smoke. Still pending: staging Worker CPU-time p95 and the D1 Free limit measurements ([docs/human-todo.md](../../docs/human-todo.md)).

## Consequences

Reversal stays medium cost while every data access goes through the repository layer. Until the staging measurements run, D1 Free limits are inferred, not measured.
