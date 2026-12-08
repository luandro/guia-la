# Review guide

Every reviewer (human, RevEngine, codex, other agents) uses these passes.
Read `docs/features/<slug>/spec.md` and `plan.md` first when they exist.

## Passes

1. **Bugs** — wrong behavior, broken edge cases, missing tests for the change,
   a test edited during a bug fix, TDD evidence missing (no red run quoted).
2. **Security and privacy** — secrets, injection, auth or tenancy gaps,
   personal data in logs or analytics, anything on
   [docs/security/APPROVAL-LIST.md](docs/security/APPROVAL-LIST.md) done
   without a recorded owner yes.
3. **Compliance** — the diff matches `spec.md` and `plan.md`; decisions in
   [planning/decisions.md](planning/decisions.md) are respected (i18n D-14,
   guardrails and TDD D-15, free tiers D-08); no hardcoded user-facing string.

## Severity

- **Important** — must be fixed or answered before merge.
- **Nit** — optional. At most five nits per review.

Skip generated paths: `planning/phases/*.html`, `planning/index.html`.
The authoring agent never approves its own PR. Repeated findings go into
AGENTS.md (or CLAUDE.md) so they stop recurring.

## Auto-merge record

Posted as a PR comment after a successful auto-merge under D-17. It never
claims that the owner reviewed or approved the PR.

```
Auto-merged under D-17 (standing policy). This is not an owner review of this PR.
Head <40-char sha>; base main@<sha>; merge commit <sha>
Bar: files 4/6, lines 180/250 (non-test 90/120), deps 0, migrations 0, stop-list hits 0
Senior A <model id> READY @<head sha>: <link> | Senior B <model id> READY @<head sha>: <link>
Threads 0 unresolved | CI <run url> success @<head sha> | Escalations: none requested
Proof <path> @<head sha>; vision <model id> PASS against the criteria in <intent.md path>
Branch: deleted | kept (stacked child #m retargeted before merge)
```

The record never says "verified", "works" or "passed" without a linked run,
never mentions a review at a commit other than the head, and never claims
human QA or an escalation happened when it did not.
