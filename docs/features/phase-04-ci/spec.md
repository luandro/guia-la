# Spec: Phase 04 CI on free tiers

- **Intent:** [intent.md](intent.md)
- **Requirements:** The ten tasks below follow the phase breakdown. Tasks 1–5
  form required 04a; tasks 6–10 form 04b. 04b may continue during phases 05/06
  ([phase-04.md:68-87](../../../planning/src/phases/phase-04.md#L68)).

## Tasks and existing coverage

1. **Fast gate:** Run typecheck, lint, unit tests, web export, full-history
   trufflehog, i18n completeness, dependency audit and CodeQL on every PR. Add
   pnpm cache, cancellation, Storybook and snapshot slots
   ([phase-04.md:72](../../../planning/src/phases/phase-04.md#L72)). Current
   `ci.yml` runs `pnpm check` (format, lint, typecheck, i18n, brand colors,
   tests), `pnpm s1` (includes `export:web`), `pnpm credentials:check` on that
   export, production high+ audit, full-history trufflehog, frozen install,
   Node pin, pnpm cache and concurrency, and CodeQL for `actions` and
   `javascript-typescript` on every PR and push to main. Every push to main
   also runs `pnpm test:parity` and `pnpm deps:check`; on a PR both are
   path-filtered. Parity runs when D1 paths, SQL, the lockfile,
   `pnpm-workspace.yaml` (workerd's `allowBuilds`), `ci.yml` or `scheduled.yml`, or a
   `package.json` with a `workerd`, `miniflare` or `wrangler` dependency key
   changed; `deps:check` runs when a `package.json`, `pnpm-lock.yaml` or
   `pnpm-workspace.yaml` changed. The Fast gate needs the secret scan, docs,
   workspace and codeql jobs and fails unless all of them succeeded; it is
   the one check branch protection should require (D-16), and the owner
   changes branch protection. `scheduled.yml` runs parity and the backup
   drill weekly and the pin check daily. Storybook builds only in the
   separate non-required a11y job. Verify actual branch protection and add
   missing coverage, including required-gate enforcement
   ([ci.yml:16-27,42-176,242-282](../../../.github/workflows/ci.yml#L16),
   [package.json:10-29](../../../package.json#L10),
   [phase-04.md:203-207,213-215](../../../planning/src/phases/phase-04.md#L203)).
2. **Preview:** Deploy the export for each PR, verify it serves that build and
   document its URL pattern. Update on push and remove on close; mark an old
   preview stale after failure ([phase-04.md:73,110-114](../../../planning/src/phases/phase-04.md#L73)).
3. **Comment:** Post and update preview URL, artifact links and commit SHA on
   re-push, with known limitations ([phase-04.md:74,144](../../../planning/src/phases/phase-04.md#L74)).
4. **Provenance:** Embed SHA and profile in artifact names; record SHA-256
   checksums and a live-commit file plus workflow summary per deploy
   ([phase-04.md:75,145](../../../planning/src/phases/phase-04.md#L75)).
5. **Bundle hygiene:** Scan exported web output for secret-shaped strings and
   fail on hits. Demonstrate a planted canary fails and passes after removal;
   treat Atlas output as secret and keep values out of evidence
   ([phase-04.md:76,120-133,189-195](../../../planning/src/phases/phase-04.md#L76)).
6. **Expo setup:** Add development and preview profiles and initial Workflows
   definitions. Inventory credential names, locations and account linkage,
   never values ([phase-04.md:66,77,147](../../../planning/src/phases/phase-04.md#L66),
   [APPROVAL-LIST.md:29-36](../../security/APPROVAL-LIST.md#L29)).
7. **Native triggers:** Run native builds for a `native` label or relevant
   native paths, plus a weekly or manual cadence, with a budget cap; never on
   every PR by default. The approved D-08 consequences set the weekly or manual
   cadence ([decisions.md:83](../../../planning/decisions.md#L83)); the owner
   confirmed it in D-16 on 2026-12-01, and the phase page now matches
   ([phase-04.md:78](../../../planning/src/phases/phase-04.md#L78)).
8. **Budget:** Record the owner-set ceiling, 80% alerts and failure-alert
   channel. Track the phase's stated 15 builds per platform per month and
   Workers/D1 daily limits; add actuals when available. Verify current plan
   allowances before relying on these historical figures
   ([phase-04.md:79,85-86,149](../../../planning/src/phases/phase-04.md#L79)).
9. **Simulator strategy:** Record the cloud simulator and Actions emulator
   options and S12/S13 measurements; defer the choice to Phase 05
   ([phase-04.md:80,137-138,249-251](../../../planning/src/phases/phase-04.md#L80)).
10. **Evidence:** Upload logs, produced screenshots and checksums; document
    artifact and log retention ([phase-04.md:81,151](../../../planning/src/phases/phase-04.md#L81)).

## Design and guardrails

Use one deploy target per environment; no production deploy, custom domain,
DNS or store submission in this phase. Use frozen lockfiles, lockfile-scoped
caching and cancel superseded runs. A failed export must not present a stale
preview as current, and cancellation must not leave a half-deploy
([phase-04.md:87,110-133,175](../../../planning/src/phases/phase-04.md#L87)).
Keep pre-commit and CI fast checks aligned. Name each gate's failure class and
fix or remove a flaky or ineffective gate
([phase-04.md:118-120](../../../planning/src/phases/phase-04.md#L118),
[decisions.md:121-125](../../../planning/decisions.md#L121)); never weaken a
failing test without owner approval ([APPROVAL-LIST.md:21](../../security/APPROVAL-LIST.md#L21)).

Phase 03 candidates: add `pnpm visual` and `pnpm a11y:app` as non-required jobs
first. Visual comparison needs the pinned Docker image; assess a container job
and preserve the pinned environment. These are candidates, not existing CI
coverage ([package.json:23-29](../../../package.json#L23),
[phase-03 plan.md:141-157,178-180](../phase-03-design-system/plan.md#L141),
[ci.yml:68-97](../../../.github/workflows/ci.yml#L68)).

## Acceptance and verification

04a requires a real PR with a green required fast gate, a live preview serving
the current SHA, a QA comment, provenance and no bundle secrets. Show canary
red/green and fail-closed demonstrations for trufflehog, i18n, audit and CodeQL.
Verify teardown, checksums, stale and cancelled runs. Run the same gate commands
from a clean checkout and inspect raw preview HTML with JavaScript disabled
([phase-04.md:154-175,191-218](../../../planning/src/phases/phase-04.md#L154)).
04b requires one Android and one iOS pipeline build within the recorded budget,
or an explicit credentials blocker; record the blocker rather than claiming a
build passed. The roadmap states successful builds as its exit; keep a blocker
visible rather than calling that stricter exit complete
([phase-04.md:197-210](../../../planning/src/phases/phase-04.md#L197),
[roadmap.md:17](../../roadmap.md#L17)). Proposed checks include actionlint,
Expo doctor, `sha256sum` and native builds; record actual results, not the
phase's research status ([phase-04.md:177-189](../../../planning/src/phases/phase-04.md#L177)).

## i18n and flags

D-14 requires `en`, `pt-BR`, `es`, `fr`, `nl`, `de` and fails CI for missing
keys ([decisions.md:112-114](../../../planning/decisions.md#L112)). D-03 status:
**approved — by the owner on 2026-11-21. Spike S1 must still pass; if it fails,
the fallback (a) returns to the owner as a new decision**
([decisions.md:48-53](../../../planning/decisions.md#L48)). The phase calls
D-08 proposed in one historical reference, but the decision register says
approved; use the register status ([phase-04.md:56](../../../planning/src/phases/phase-04.md#L56),
[decisions.md:81-85](../../../planning/decisions.md#L81)).
