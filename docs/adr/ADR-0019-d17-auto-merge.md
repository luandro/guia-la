# ADR-0019. Auto-merge policy for routine PRs

- **Decision register:** D-17
- **Status:** proposed
- **Date:** 2026-12-08
- **Deciders:** owner
- **Phase gate:** 07 (applies repo-wide)
- **Reversal cost:** low; revert the policy text and the standing exception
- **Related:** [decision register, D-17](../../planning/decisions.md); [ADR-0018](ADR-0018-d16-phase-04-pipeline.md) (D-16 precedent); [approval list](../security/APPROVAL-LIST.md); [REVIEW.md](../../REVIEW.md)

## Context

Agents run the full review cycle, but every hard PR merge is the owner's. The owner wants a standing policy so routine, low-risk PRs do not need a per-PR owner approval, while risky changes keep the owner gate.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Owner merges every hard PR (status quo) | Maximum owner control over every risky diff | Owner is a bottleneck on every routine PR | — |
| Per-PR owner approval with an agent merge | Owner sees each PR before merge | Still needs an owner round-trip per PR | — |
| Standing policy with a stop list, a mechanical bar, senior verdicts, proof artifacts and rate limits (chosen) | Routine PRs merge without per-PR owner approval; risky changes keep the gate | The bar and stop list must be applied exactly at the head | Four Opus 5.5 senior review rounds, 2026-12-08 |

## Decision

See the register entry D-17 and the auto-merge bar in `AGENTS.md`: a stop list — governance and architecture files, approval-list categories, and paths that control the checks themselves — where a touching PR gets an explicit risk notice to the owner instead of a merge; at most 250 changed lines and at most 120 outside tests; at most 6 files in one package; no dependency, env, migration, or shared-type change; two seniors from different families READY at the head; zero unresolved threads; green CI; a proof artifact at the reviewed head, with UI checked by the `vision_checker` role; at most 3 auto-merges a day and 2 per feature slug; a `NEEDS-HUMAN` veto from either senior; escalations stay human gates; cleanup through a follow-up PR; the record format in `REVIEW.md`; and new PRs only.

## Evidence

Four Opus 5.5 senior review rounds on 2026-12-08: the draft was NOT READY, the holes were fixed, and the final text was reviewed.

## Consequences

Routine PRs can merge without the owner. Governance, auth/tenancy/secrets/deploy/billing/migrations and architecture files still need the owner. The policy is recorded as D-17 and as the standing exception in the approval list.
