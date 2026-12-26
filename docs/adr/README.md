# Architecture decision records

Seed ADRs for the guia.la platform. One ADR per decision in the
[decision register](../../planning/decisions.md), which is the source of
truth. Statuses are copied from the register verbatim and never upgraded.
On any conflict, the register wins.

| ADR | Decision | Title | Status |
|---|---|---|---|
| [ADR-0000](ADR-0000-template.md) | — | Template | — |
| [ADR-0001](ADR-0001-d00-platform-identity.md) | D-00 | Platform identity | approved |
| [ADR-0002](ADR-0002-d01-names-identifiers.md) | D-01 | Names and identifiers | approved (buy `guia.la` before first store release) |
| [ADR-0003](ADR-0003-d02-client-stack.md) | D-02 | Client stack | proposed |
| [ADR-0004](ADR-0004-d03-web-rendering-seo.md) | D-03 | Web rendering and SEO | approved (S1 must pass; else fallback returns to owner) |
| [ADR-0005](ADR-0005-d04-backend.md) | D-04 | Backend | approved (owner accepted, 2026-12-08; staging measurements pending) |
| [ADR-0006](ADR-0006-d05-maps.md) | D-05 | Maps | approved for pilot (tile source revisited later; S6 still runs) |
| [ADR-0007](ADR-0007-d06-widget-exclusion-scope.md) | D-06 | Widget exclusion scope | approved |
| [ADR-0008](ADR-0008-d07-distribution.md) | D-07 | Distribution | proposed |
| [ADR-0009](ADR-0009-d08-ci-build-budget.md) | D-08 | CI and build budget | approved |
| [ADR-0010](ADR-0010-d09-editor-authentication.md) | D-09 | Editor authentication | approved (role scope confirmed 2026-12-08) |
| [ADR-0011](ADR-0011-d10-offline-v1.md) | D-10 | Offline v1 | proposed |
| [ADR-0012](ADR-0012-d11-licensing.md) | D-11 | Licensing | approved (code only; content license open) |
| [ADR-0013](ADR-0013-d12-legacy-key-rotation.md) | D-12 | Legacy key rotation | proposed — owner TODO (tsk #297) |
| [ADR-0014](ADR-0014-d13a-no-account-required-to-read.md) | D-13a | No account required to read | approved |
| [ADR-0015](ADR-0015-d13b-no-visitor-accounts-v1.md) | D-13b | No visitor accounts at all in v1 | approved (owner accepted, 2026-12-08) |
| [ADR-0016](ADR-0016-d14-i18n.md) | D-14 | Internationalization from day one | approved — owner, 2026-11-22; library chosen by a Phase 02 spike |
| [ADR-0017](ADR-0017-d15-guardrails-tdd.md) | D-15 | Guardrails first, TDD, AI-native SDLC | approved — owner, 2026-11-22 |
| [ADR-0018](ADR-0018-d16-phase-04-pipeline.md) | D-16 | Phase 04 pipeline choices | approved — owner, 2026-12-01 |
| [ADR-0019](ADR-0019-d17-audit-log-retention.md) | D-17 | Audit log identity and retention | approved (owner, 2026-12-08) |
| [ADR-0020](ADR-0020-d18-accepted-auth-risks.md) | D-18 | Accepted Access auth risks | approved (owner, 2026-12-08) |
| [ADR-0021](ADR-0021-d19-test-gate-cadence.md) | D-19 | Test gate and parity cadence | approved (owner, 2026-12-08) |
| [ADR-0022](ADR-0022-d20-governance-records.md) | D-20 | Governance records | approved (owner, 2026-12-08) |
| [ADR-0023](ADR-0023-d21-serra-demo-data.md) | D-21 | Serra demo destination data | approved (owner, 2026-12-08) |
| [ADR-0024](ADR-0024-d22-fork-pr-test-report.md) | D-22 | Fork-PR test report artifact | approved (owner, 2026-12-08) |
| [ADR-0025](ADR-0025-d23-cloudflare-plan-flag.md) | D-23 | Cloudflare plan flag | approved (owner, 2026-12-08) |
| [ADR-0026](ADR-0026-d24-auto-merge.md) | D-24 | Auto-merge policy | approved (owner, 2026-12-11) |
| [ADR-0027](ADR-0027-d25-senior-decisions.md) | D-25 | Senior-agreement decisions | approved (owner, 2026-12-12) |
| [ADR-0028](ADR-0028-d26-phase-06-widget-architecture.md) | D-26 | Phase 06 widget architecture | proposed |
| [ADR-0029](ADR-0029-d27-phase-07-api-choices.md) | D-27 | Phase 07 API choices settled by senior agreement | proposed |
| [ADR-0030](ADR-0030-d28-suggested-edits.md) | D-28 | Suggested edits for published places | proposed |
| [ADR-0031](ADR-0031-d29-review-without-ohmybug.md) | D-29 | Review without OhMyBug, and the senior deadlock rule | approved (owner, 2026-12-25) |
| [ADR-0032](ADR-0032-d30-small-launch-cotiju-app.md) | D-30 | Small public launch on cotiju.app | approved (owner, 2026-12-26) |

Each register entry has one ADR; D-13a and D-13b are separate records. The
register wins on any conflict. Phase playbooks live at
`planning/src/phases/phase-00..10.md`; the planning review is at
[planning/review.md](../../planning/review.md).

