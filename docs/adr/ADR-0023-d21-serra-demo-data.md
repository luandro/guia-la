# 23. Serra demo destination data

- **Decision register:** D-21
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Date:** 2026-12-08
- **Deciders:** owner
- **Phase gate:** 07
- **Reversal cost:** low; fixture data
- **Related:** [decision register](../../planning/decisions.md); D-14 (i18n); D-05 (maps)

## Context

Phase 07 needed a time zone for Serra and a decision on its boat and tide fixtures. Serra is a mountain destination with no water journey.

## Options considered

The register records no alternatives.

## Decision

Serra's time zone is `America/Sao_Paulo` (already in `packages/fixtures/serra/destination.json`). The Serra fixture is a synthetic mountain destination with no boats and no tides, by design.

## Evidence

Owner decision, 2026-12-08; the destination fixture and the absence of Serra boat or tide files.

## Consequences

Serra reads as a destination with places only: boat and tide routes answer for it without data (an empty list, or an unavailable series), and no synthetic water data is invented for it.
