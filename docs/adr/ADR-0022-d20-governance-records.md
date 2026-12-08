# 22. Governance records

- **Decision register:** D-20
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Date:** 2026-12-08
- **Deciders:** owner
- **Phase gate:** 00
- **Reversal cost:** low
- **Related:** [decision register](../../planning/decisions.md); D-13b (no visitor accounts); D-15 (guardrails)

## Context

Two process facts from the Phase 05 work were not yet in the register: how an owner approves a governance PR, and what the credential-prompt lint does after negation suppression was removed.

## Options considered

The register records no alternatives.

## Decision

- **Head-SHA approval.** An owner comment on a governance PR that names the approved head SHA is a recorded approval. A label or a review is not the only form. #54 is the first planned use of this procedure; its owner comment is pending.
- **Credential lint.** Negation suppression was removed from the #53 string lint (commit `0e487a1`). A negated prompt such as "sign-in is not required" is still flagged: a false positive costs a reworded string, while a false negative would hide a real prompt. Justified exceptions go in `tools/no-credential-check/allowlist.json` with a reason (empty today).

## Evidence

Commit `0e487a1` (drop negation suppression, allowlist exact phrases) and [docs/quality/security-gates.md](../quality/security-gates.md). The #54 owner comment is pending.

## Consequences

Authors can expect a negated credential phrase to fail the check and must reword it or add an allowlist entry with a reason. Owner approval can be given as a comment naming the head SHA.
