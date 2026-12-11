# ADR-0026. Auto-merge policy

- **Decision register:** D-24
- **Status:** approved — owner, 2026-12-11 (chosen in a Claude Code session; the recorded approval is the owner's comment naming the head SHA on the PR that amends this entry)
- **Date:** 2026-12-08
- **Deciders:** owner
- **Phase gate:** 07 (applies repo-wide)
- **Reversal cost:** low; revert the policy text and the standing exception
- **Related:** [decision register, D-24](../../planning/decisions.md); [ADR-0018](ADR-0018-d16-phase-04-pipeline.md) (D-16 precedent); [approval list](../security/APPROVAL-LIST.md); [REVIEW.md](../../REVIEW.md)

## Context

The owner wants a standing policy for main-based PRs, with senior review and an owner-only stop list.

Amended 2026-12-11: the policy now covers open and future PRs, including governance and workflow edits within its limits. It removes the former size, file, rate and vision proof limits.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Owner merges every hard PR (status quo) | Maximum owner control over every risky diff | Owner is a bottleneck on every routine PR | — |
| Per-PR owner approval with an agent merge | Owner sees each PR before merge | Still needs an owner round-trip per PR | — |
| Standing policy with senior verdicts and a stop list (chosen) | Qualifying PRs merge without per-PR owner approval | Review and stop-list conditions must hold at the head | Owner decision, 2026-12-11 |

## Decision

An agent may merge any PR based on `main`, including governance and workflow files, at a head reviewed after this approval. Two seniors from different model families (today Claude Opus and Codex gpt-6.2-sol) must each end a fresh session that wrote no commit on the PR with `VERDICT: MERGE` at that head. Any push invalidates both; either may veto with `NEEDS-HUMAN`. CI must be green on a run against current `main`, mergeStateStatus CLEAN, and review threads resolved. A behaviour change needs a test committed red first and quoted red and green runs. Hard PRs run the PR review cycle first, including codex review and OhMyBug lite when triggered. `SKIP_BUGHUNT=1` is allowed for the merge after that.

The owner-only stop list covers approval-list actions 1-6, 8, 10, 11 and 13; removing, skipping or weakening any check, gate, hook, required job, review step or test (items 7 and 12), including in `scripts/check.sh`, `.pre-commit-config*`, `.claude/settings*` and hooks, `CODEOWNERS` and branch protection; dependency or lockfile changes, including Dependabot PRs; edits to the approval list, D-24, ADR-0026 or the AGENTS.md auto-merge section; and changing decision statuses in `planning/decisions.md` or `docs/adr/`. New decisions may be proposed as `proposed`. Say which item applies and why, then wait for the owner.

Post the merge record as a PR comment per REVIEW.md with reviewers, verdicts, head SHA and CI run. Never post an approval or an “Owner approval” comment on the owner's behalf. D-16 and the MVP merge practice of 2026-12-10, when the owner commented with the SHA after both seniors agreed, are precedents.

## Evidence

Four Opus 5.5 senior review rounds on 2026-12-08: the draft was NOT READY, the holes were fixed, and the final text was reviewed.

## Consequences

Qualifying PRs can merge without a per-PR owner comment. Stop-list items still need the owner. The policy is recorded as D-24 and as the standing exception in the approval list.
