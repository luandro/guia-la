# ADR-0030. Suggested edits for published places

- **Decision register:** D-28
- **Status:** proposed — owner decided items 3 and 13 on 2026-12-17 ([#75 comment](https://github.com/luandro/guia-la/pull/75#issuecomment-7819063475)); status stays proposed until the owner sets D-28 to approved.
- **Date:** 2026-12-17
- **Deciders:** owner
- **Phase gate:** 07
- **Reversal cost:** low before the migration; medium after it
- **Related:** [decision register, D-28](../../planning/decisions.md); [ADR-0029](ADR-0029-d27-phase-07-api-choices.md); [spec](../features/phase-07-suggested-edits/spec.md)

## Context

Any editor of a destination can change a published place, and the change is public at once. Publishing the same place is limited to its creator or an admin.

## Options considered

| Option | Pros | Cons | Evidence needed |
|---|---|---|---|
| Keep the same-destination scope (D-27) | Fast; any editor can fix a mistake | An edit goes public without review | None |
| Creator or admin only | Simple; matches publish | Nobody can fix a mistake while the creator and admins are away | Owner decision |
| Creator or admin edit; others suggest | Others can help, and nothing goes public without review | A new table, routes and screen | Owner decision |

## Decision

The creator of a published place and the admins of its destination edit it directly. Any other editor of that destination sends a suggestion, and the public page changes only when the creator or an admin accepts it. Draft places keep the same-destination editor scope. Each place PATCH (draft or published) and each suggestion write (create, accept, reject, withdraw) rechecks the actor's live destination role, so a revoked role cannot write; publish and unpublish keep today's request-time role check and are out of scope for D-28. Signed-in editors only.

## Evidence

The specification lists the rules and the tests that must prove them.

## Consequences

If approved, this replaces the published-place PATCH choice in D-27. Suggestions store role ids, which are pseudonymous personal data, and are deleted once 24 UTC calendar months have passed since their `created_at`; a decision does not extend retention. D-17 covers audit rows only; the owner decided the 24-month limit with item 13 on 2026-12-17.
