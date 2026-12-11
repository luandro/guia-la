# 25. Cloudflare plan flag

- **Decision register:** D-23
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Date:** 2026-12-08
- **Deciders:** owner
- **Phase gate:** 07
- **Reversal cost:** low; a Worker variable and the code that reads it
- **Related:** [decision register](../../planning/decisions.md); D-04 (backend); D-08 (CI and build budget)

## Context

The project runs on Cloudflare's Free plan (D-08), but some behavior may exist only on a paid plan. Code needs to know which plan it runs on without guessing from the presence of a binding.

## Options considered

The register records no alternatives.

## Decision

Approved requirement; the implementation is pending in 07-14 (branch `p07-14`). A Worker var `CF_PLAN` is `"free"` (the default; an unknown value falls back to free) or `"paid"`. Paid-only behavior turns on only when the flag is `"paid"` and the needed binding exists. v1 must work on the Free plan.

Current sizing: ingest caps at `MAX_TARGETS = 8`, which the code comments as 8 targets x (2 reads + 4 attempts) = 48 <= 50 D1 queries per invocation ([job.ts:20-21](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/apps/api/src/ingest/job.ts#L20)).

## Evidence

Owner decision, 2026-12-08. The sizing comment is in `apps/api/src/ingest/job.ts`.

## Consequences

Once 07-14 lands, an unknown or missing flag behaves like Free, which is the safe default. A paid feature cannot turn on just because its binding happens to exist.
