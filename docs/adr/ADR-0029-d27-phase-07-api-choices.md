# ADR-0029. Phase 07 API choices settled by senior agreement

- **Decision register:** D-27
- **Status:** proposed
- **Date:** 2026-12-13
- **Deciders:** two senior reviewers under D-25 (PR #100)
- **Phase gate:** 07
- **Reversal cost:** low before implementation; medium after migration or write-path changes ship
- **Related:** [decision register, D-27](../../planning/decisions.md); [ADR-0027](ADR-0027-d25-senior-decisions.md); [Phase 07 spec](../features/phase-07-api/spec.md)

## Context

Phase 07 needs clear ownership of migration records, a published-place edit policy that preserves the existing authorization scope, and tide status that distinguishes stations.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Leave the choices implicit | No additional decision record | Migration ownership, edit eligibility and station status remain ambiguous | Phase 07 review |
| Record the choices under D-25 | Makes the boundaries and follow-up tests explicit | Implementation and its review remain necessary | Senior agreement under D-25 and D-24 conditions |

## Decision

Settled by senior agreement under D-25:

- Wrangler's `d1_migrations` is the remote migration record; the local test runner owns `migrations_log`. Remote execution remains human-only (item 11).
- Published-place PATCH retains the existing same-destination editor scope, without publish's creator-or-admin restriction. Validate the resulting published row's publish eligibility and consent conditions atomically with the versioned mutation; reject invalid edits. Add red-first regression and concurrency tests. Changing authorization scope is an owner option (item 3); D-28 proposes that change and replaces this choice if approved.
- Key tide fetch status by destination, source and station, and read the matching station's status, so one station's success cannot hide another's failure. Add a migration and red-first multi-station and parity tests before relying on it.

## Evidence

PR #100 senior review identified the need to record these lasting choices and clarify PATCH authorization. D-25 and D-24 conditions apply before these proposals take effect.

## Consequences

Migration records have distinct owners; published-place edits retain their current authorization scope while requiring atomic eligibility validation; and station status must not mask failures at another station. Live cost persistence and authorization changes remain human-only questions.
