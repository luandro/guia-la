# 15. No visitor accounts at all in v1

- **Decision register:** D-13b
- **Status:** approved — accepted by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Date:** 2026-11-21 (proposed); accepted 2026-12-08
- **Deciders:** owner
- **Phase gate:** 07
- **Reversal cost:** not stated in the register
- **Related:** [decision register](../../planning/decisions.md); D-13a (no read accounts); D-09 (editor authentication)

## Context

D-13a keeps public reads open. Whether v1 needs visitor accounts at all was open: master plan §08 marked it for validation against real visitor journeys.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| No visitor accounts in v1 (accepted) | Simplest; consistent with D-13a | Some journeys may need identity | Credential check in CI; route-table asserts |
| Visitor accounts when a feature needs them | Adds identity only on demand | Later migration work | A concrete feature need |

## Decision

Ship v1 with editor accounts only. Introduce visitor accounts only when a concrete feature needs them.

## Evidence

#53's no-credential-prompt check, wired into CI by the CI-gates PR #81, and the 07-13 route-table asserts (#82).

## Consequences

v1 carries no visitor identity. A future feature that needs one starts a new decision.
