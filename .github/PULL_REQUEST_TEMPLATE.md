<!--
Evidence rules: docs/evidence/PR-EVIDENCE.md.
Never write "passed", "works" or "verified" unless a run exists in this PR,
quoted verbatim. Redact secrets and personal data in excerpts, screenshots
and artifacts.
-->

## Summary

One paragraph: what and why.

## Phase-task

<!-- The PR unit from the phase playbook, e.g. "PR 00-6 evidence rules". -->

## Commands run

<!-- Only commands actually run. Quote verbatim excerpts; do not retype
     from memory. If none: write "not run" and why. -->

- `<command>` — "<verbatim output excerpt>"

## Artifacts

<!-- At least one for any behavioral claim.
     kind: screenshot | recording | report | link
     Commit under docs/evidence/YYYY-MM/<pr-slug>/ and link here. -->

-

Test report: <link to the `test-report-<sha>` artifact of this PR's CI run>

## Risks

What could still be wrong.

## Docs updated

<!-- Files this PR changed or had to update. Write "none" if none. -->

-

## Next unblocked

<!-- The PR unit this work unblocks, or "none". -->

## Review tier

<!-- Pick one per AGENTS.md. -->

- [ ] Non-hard (docs/setup/config/scaffolding): self-review, `SKIP_BUGHUNT`
  merge; governance files need owner approval, or merge under D-24 when
  every AGENTS.md condition holds and its stop list is untouched
- [ ] Hard PR: full cycle
