# Handoff — Phase 05, every open PR waiting on the owner — 2026-12-05

Done:
- [#57](https://github.com/luandro/guia-la/pull/57) (Expo patch bump, no
  release-age exclusions) merged as d958b75. Opus MERGE 0.88, codex sol
  MERGE 0.91. `EAS build` failed on the missing `EXPO_TOKEN`, so no native
  build has verified the bump.
- #53: CodeQL alert 14 fixed (linear blanking scanner, tests first). Head
  eefc622, Fast gate green. Opus MERGE 0.92, sol CHANGES 0.95, so not merged.
  Details in the latest PR comment.
- #51, #52, #54, #55, #56 closed and reopened to re-run CI. #51, #52, #55
  and #56 now pass the Fast gate. Heads unchanged.

Next: act on the owner's answers below, lowest PR number first.

Blocked on (owner):
- #51: approve the 3 new baselines.
- #52: approve the quality protocol.
- #53: choose (a) merge as is and file follow-ups, (b) more fix rounds, or
  (c) replace the scanner with parse5.
- #54: governance approval; the comment
  `gitleaks-config-approved ef2462c87e0ac79e2715f76191927c19d57fe230`; and
  `Dependency review` fails with "Forbidden" from the dependency-review API.
  Inferred cause: the repository's Dependency graph setting is off.
- #55: governance approval and the fork-artifact decision.
- #56: review the evidence.
- Phase 04 items and board task T297, as in the 2026-12-02 checkpoint.

Blocked until those merge: the follow-ups listed in the 2026-12-02
checkpoint.

Not yet recorded: no owner approval was found on any open PR. The items under
"Not yet recorded" in the 2026-12-02 checkpoint are unchanged.

Harness notes:
- Gemini `gemini-4-neon-high` is out of quota until about 2026-12-08.
- Kimi (opencode-go) is at its weekly limit.
- codex `gpt-6.2-sol` served as second senior.

Files touched: `apps/app/package.json`, `pnpm-lock.yaml` (#57);
`tools/no-credential-check/` (#53); this file.
