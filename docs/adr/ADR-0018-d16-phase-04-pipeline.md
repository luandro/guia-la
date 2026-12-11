# ADR-0018. Phase 04 pipeline choices

- **Decision register:** D-16
- **Status:** approved — by the owner on 2026-12-01 (Claude Code session, recorded on the PR that adds this entry)
- **Date:** 2026-12-01
- **Deciders:** owner
- **Phase gate:** 04
- **Reversal cost:** low; each choice is a workflow or config edit
- **Related:** [decision register, D-16](../../planning/decisions.md); D-08 (CI and build budget); [Phase 04 plan](../features/phase-04-ci/plan.md)

## Context

The Phase 04 plan listed owner decisions needed before work could start. The phase page said nightly native builds, while the approved D-08 said weekly or manual. Real-device iOS builds need a paid Apple Developer Program membership, which the $0 ceiling in D-08 rules out.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Weekly + manual native builds (chosen) | Fits 15 + 15 free EAS builds a month | Slower native feedback | S12 build minutes |
| Nightly native builds | Faster feedback | About 30 builds a month would exhaust the free allowance | — |
| iOS simulator builds (chosen) | No Apple account needed | Not installable on a phone | — |
| iOS device builds | Real-device testing | $99/year Apple membership | — |
| Workers previews, Expo Hosting fallback (chosen) | Matches the expected production host | Preview URL mechanics unverified | Task 2 verification |

## Decision

See the register entry D-16: weekly and manual native cadence; Android device plus iOS simulator builds; the fast gate becomes required after three green PRs; a $0 ceiling with an 80% alert as a `budget` GitHub issue; Workers previews on the `luandro` Cloudflare account, with Expo Hosting as the fallback; a free Expo organization; owner-created secrets; and a standing approval for Phase 04 workflow PRs that both seniors approve, excluding secrets, deploys, branch protection, account linkage and paid plans. Since 2026-12-11, agent merges follow D-24 (ADR-0026) instead, including its stop list.

## Evidence

Owner answers in the Claude Code session on 2026-12-01. Expo free-plan limits: [planning/research/expo-stack.md](../../planning/research/expo-stack.md) §1.8.

## Consequences

Phase 04 work can start without a per-PR owner approval for workflow changes. Owner actions remain: create the Expo organization, add the tokens, and change branch protection.
