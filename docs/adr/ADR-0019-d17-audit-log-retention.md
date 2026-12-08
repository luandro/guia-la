# 19. Audit log identity and retention

- **Decision register:** D-17
- **Status:** approved — by the owner on 2026-12-08; the recorded approval is the owner's comment, naming the approved head SHA, on the PR that adds this entry, posted before it merges
- **Date:** 2026-12-08
- **Deciders:** owner
- **Phase gate:** 07
- **Reversal cost:** medium once production audit rows exist; deleted rows cannot be restored
- **Related:** [decision register](../../planning/decisions.md); D-09 (editor authentication); D-15 (guardrails); [APPROVAL-LIST](../security/APPROVAL-LIST.md) item 13

## Context

Every editor write produces a `content_audit` row in the same batch. The row must be useful for investigating a change without becoming a store of personal data. 07-6a writes a fixed `redacted` marker in `editor` ([place-audit.ts:17](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/packages/db/src/place-audit.ts#L17)).

## Options considered

The register records no alternatives. The open choice was whether audit rows keep the editor identity; the retention period is 24 months.

## Decision

The retention policy for audit rows is 24 months (enforcement pending). The owner approved the retention only; the stored identity form is open (raw Access email or keyed hash) and its implementation is pending. No visitor personal data is stored. As built, 07-6a writes the fixed marker `redacted`, so no identity is stored today; storing one is a follow-up unit.

What an audit row holds (`content_audit` in [packages/db/src/schema/admin.ts](https://github.com/luandro/guia-la/blob/e7e67c7a046a95a09aea2e9f894c538459633f56/packages/db/src/schema/admin.ts#L36)): destination id; source and source URL; `checked_at` and `occurred_at` instants; `editor` and `actor_role`; entity type and id; action (`create`, `update`, `publish`, `unpublish`, `delete`); route; short before/after summaries; write token. The summaries hold versions and changed column names, never content text or an address (07-6a).

## Evidence

Owner decision, 2026-12-08, recorded by this governance PR. The schema and the 07-6a write path are the evidence for what a row holds.

## Consequences

The retention policy is 24 months; until the pruning job exists, rows are kept indefinitely. No editor identity is stored in `content_audit.editor` today. A place audit row still holds the place id, and `places.created_by` holds the creator's pseudonymous `editor_roles.id`, so a surviving place's audit rows can be joined to the role that created it. If the owner later approves storing an identity, the 24-month policy applies to it too. The pruning or archival job is not built; that is an open item. Approval-list item 13 still governs the telemetry side.
