# 21. Test gate and parity cadence

- **Decision register:** D-19
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Date:** 2026-12-08
- **Deciders:** owner
- **Phase gate:** 05/07
- **Reversal cost:** low; each cadence is a workflow edit
- **Related:** [decision register](../../planning/decisions.md); D-04 (backend); D-08 (CI and build budget); D-15 (guardrails)

## Context

Phase 07 has two D1 test paths: a fast `node:sqlite` stand-in and a slower workerd parity run. Phase 05 has an Expo dependency check that broke on every branch when Expo shipped patch releases. Each needs a place in CI.

## Options considered

The register records no alternatives. The owner chose the cadence.

## Decision

- `node:sqlite` stays the D1 stand-in and the per-PR gate.
- The workerd parity run is path-filtered per PR, and runs weekly on main together with the backup drill.
- Expo `deps:check` runs daily and when a manifest or lockfile changes.

## Evidence

Owner decision, 2026-12-08. The parity cases and the backup drill exist in the Phase 07 work; the workflow wiring is the CI-gates PR (TBD).

## Consequences

Every PR gets fast D1 feedback, and the real workerd engine is checked on the paths that need it and at least weekly. A broken Expo patch release is detected by the daily run.
