# 24. Fork-PR test report artifact

- **Decision register:** D-22
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Date:** 2026-12-08
- **Deciders:** owner
- **Phase gate:** 05
- **Reversal cost:** low; one workflow setting
- **Related:** [decision register](../../planning/decisions.md); D-15 (guardrails); [retention](../pipeline/retention.md)

## Context

Phase 05's #55 (not merged) adds a SHA-named HTML test report artifact and puts its link in the job summary. #55 asked whether fork PRs should upload it too.

## Options considered

The register records no alternatives.

## Decision

The HTML test report artifact is to upload on fork PRs too, once #55 lands; 7 days is the approved retention target. #55's workflow currently sets `retention-days: 14` ([ci.yml:189](https://github.com/luandro/guia-la/blob/5bc11d8853fab5b620c26fdcd4bd923ae0c228b8/.github/workflows/ci.yml#L189) on `origin/e2e-reports`); its update is pending in #55. A `pull_request` run from a fork gets a read-only token and no secrets.

## Evidence

Owner decision, 2026-12-08, on #55.

## Consequences

Once #55 lands with the approved target, a fork PR's evidence is inspectable like a branch PR's, for 7 days (#55 sets 14 today). The run itself has a read-only token and no secrets.
