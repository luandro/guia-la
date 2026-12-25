# ADR-0031. Review without OhMyBug, and the senior deadlock rule

- **Decision register:** D-29
- **Status:** approved — owner, 2026-12-25 (the recorded approval is the owner's comment on PR #134 naming head 1cb7bb6)
- **Date:** 2026-12-18
- **Deciders:** owner
- **Phase gate:** 00
- **Reversal cost:** low
- **Related:** [decision register, D-29](../../planning/decisions.md); [ADR-0026](ADR-0026-d24-auto-merge.md); [ADR-0027](ADR-0027-d25-senior-decisions.md); [approval list](../security/APPROVAL-LIST.md)

## Context

The OhMyBug credits are gone, and the bughunter pre-PR hook blocks `gh pr merge` unless `SKIP_BUGHUNT=1` is set. D-24 can also deadlock when one senior keeps returning `NEEDS-CHANGES` with ever narrower new findings: PR #118 took 13 rounds.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Keep the OhMyBug hunt | No change | No credits left; the hook keeps blocking merges | None |
| Remove the hunt with no replacement | Simple | A hard PR loses its second review pass | Owner decision |
| Read-only Sakana review, plus a deadlock rule | No paid credits; keeps a second review; ends narrow-finding deadlocks | A third senior can outvote a dissenting one | Owner decision |

## Decision

(a) The OhMyBug lite hunt is removed from the review cycle. For a hard PR, when the old hunt triggers fire (codex/sol reported a critical or high finding, or the diff exceeds ~300 changed lines touching auth, payments or concurrency), a read-only Sakana review runs instead: `sakana exec -C <worktree> --permission-mode read-only -o <out.md> - < <brief.md>`; its Important findings must be fixed or answered before merge.

(b) The bughunter plugin is disabled for this repository in `.claude/settings.json`, so merges need no `SKIP_BUGHUNT=1`.

(c) Deadlock rule: when one D-24 senior says `VERDICT: MERGE` and the other says `NEEDS-CHANGES` for 3 consecutive rounds at successive heads, where each round's findings were fixed and the remaining findings are new and narrower (not a repeat, not a security, tenancy, data-loss or approval-list issue), the orchestrator runs a fresh read-only Sakana review at the same head as third senior. If Sakana ends with `VERDICT: MERGE` and no Important findings, the PR may auto-merge under D-24 with the dissenting findings filed as tests or tasks for the next unit and listed in the merge record. A `NEEDS-HUMAN` from any senior still stops the merge. All other D-24 conditions and the stop list still apply.

## Evidence

PR #118 ran 13 review rounds under D-24 because one senior kept returning `NEEDS-CHANGES` with new, narrower findings. The OhMyBug account has no credits left.

## Consequences

Merges no longer need `SKIP_BUGHUNT=1`. The Sakana review is read-only and replaces the paid hunt only when the old triggers fire. The third senior can break a deadlock only with `VERDICT: MERGE` and no Important findings, and the merge record names it. A `NEEDS-HUMAN` from any senior still stops the merge.
