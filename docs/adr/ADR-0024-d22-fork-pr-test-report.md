# 24. Fork-PR test report artifact

- **Decision register:** D-22
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Date:** 2026-12-08
- **Deciders:** owner
- **Phase gate:** 05
- **Reversal cost:** low; one workflow setting
- **Related:** [decision register](../../planning/decisions.md); D-15 (guardrails); [retention](../pipeline/retention.md)

## Context

Phase 05 uploads a SHA-named HTML test report as an artifact and links it from the PR. #55 asked whether fork PRs should upload it too.

## Options considered

The register records no alternatives.

## Decision

The HTML test report artifact uploads on fork PRs too, retained 7 days. A `pull_request` run from a fork gets a read-only token and no secrets.

## Evidence

Owner decision, 2026-12-08, on #55.

## Consequences

A fork PR's evidence is inspectable like a branch PR's, for 7 days. The run itself has a read-only token and no secrets.
