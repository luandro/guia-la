# Plan: Phase 04 CI on free tiers

Spec: [spec.md](spec.md). The PR units and dependencies follow the phase task
breakdown; proposed file names may change with the implementation
([phase-04.md:34-44,68-87](../../../planning/src/phases/phase-04.md#L34)).

## Owner decisions needed

- Resolve the native cadence conflict. Approved D-08 says weekly or manual
  ([decisions.md:83](../../../planning/decisions.md#L83)); the phase page says
  nightly ([phase-04.md:78](../../../planning/src/phases/phase-04.md#L78)).
  The plan follows D-08 until the owner decides.
- Approve each `.github/workflows/` change before merge. Approve any branch
  protection action that disables a required check. Confirm the required fast
  gate and repository allowance before relying on them
  ([APPROVAL-LIST.md:16-18](../../security/APPROVAL-LIST.md#L16),
  [phase-04.md:60-61,213-215](../../../planning/src/phases/phase-04.md#L60)).
- Before preview deployment or resource creation, approve the chosen free
  provider, account linkage and deploy. Approve any credential creation or
  secret setup separately. Verify URL mechanics and free allowance first
  ([phase-04.md:58-66,135-137,232-234](../../../planning/src/phases/phase-04.md#L58),
  [APPROVAL-LIST.md:11,20,35](../../security/APPROVAL-LIST.md#L11)).
- Before Expo linkage, secret setup or native runs, approve the account linkage
  and credentials, set the free-tier ceiling, and decide the alert channel and
  thresholds. Apple provisioning is an owner action. A paid upgrade needs a new
  decision ([phase-04.md:64-66,79,85-86,149,232-234](../../../planning/src/phases/phase-04.md#L64),
  [decisions.md:81-85](../../../planning/decisions.md#L81)).

## Files and order of work

Each row describes a PR. Workflow edits are governance and need recorded owner
approval before merge. Any deploy, secret or linkage also needs approval before
that action. Dependencies below follow the task table; 04a precedes later claims
of CI evidence. TDD means commit a failing behavior test first, then fix and
quote red and green output. Do not weaken failing tests
([phase-04.md:68-86](../../../planning/src/phases/phase-04.md#L68),
[decisions.md:121-126](../../../planning/decisions.md#L121),
[APPROVAL-LIST.md:18-21](../../security/APPROVAL-LIST.md#L18)).

| PR | Depends on; proposed files and work | Governance and decisions before work | Evidence and risk |
| --- | --- | --- | --- |
| 04-1 | Phase 02; `.github/workflows/ci.yml` or fast-gate workflow, gate tests and supporting scripts. Close the task 1 gaps; assess Phase 03 visual and app a11y as non-required first. | Yes. Check owner direction on required-check configuration; approve workflow before merge. | Real PR and clean checkout; red-test each named security/i18n gate, record green commands, syntax check and required-check status. Risk: a green optional job allows merge while the gate is red. [phase-04.md:72,191-207,213-215](../../../planning/src/phases/phase-04.md#L72) |
| 04-2 | 04-1; `.github/workflows/web-preview.yml`, preview scripts and `docs/pipeline/provenance.md`. | Yes. Provider, account, deploy and any secrets need approval before those actions. | Verify URL serves the PR export, updates on push and returns gone on close. Test failed export and cancellation. Risk: stale or half-deployed preview. [phase-04.md:73,110-114,154-175](../../../planning/src/phases/phase-04.md#L73) |
| 04-3 | 04-2; preview workflow, comment automation and tests. | Yes. Owner approves workflow; deploy and secret approvals from 04-2 apply. | Real PR comment has current SHA, links and limitations; re-push updates it and failure marks stale. Risk: reviewer sees an old SHA. [phase-04.md:74,110-114,144](../../../planning/src/phases/phase-04.md#L74) |
| 04-4 | 04-2; preview workflow, provenance scripts/tests and `docs/pipeline/provenance.md`. | Yes. Owner approves workflow; deploy approval applies. | Compare artifact name and checksum with `sha256sum`; check live-commit file and summary against head. Risk: wrong artifact attribution. [phase-04.md:75,145,158-159](../../../planning/src/phases/phase-04.md#L75) |
| 04-5 | 04-2; gate workflow, bundle scan script and tests. | Yes. Owner approves workflow; approval applies before any preview deployment. | Plant a non-secret canary, show failure naming its file, remove it and show green. Keep secret values out of evidence. Risk: a scan misses a leak. [phase-04.md:76,120-133,189-195](../../../planning/src/phases/phase-04.md#L76) |
| 04-6 | 04-1; `eas.json`, `.eas/workflows/*.yml`, credential inventory and any GitHub workflow. | Governance if `.github/workflows/` changes. Approve Expo linkage and secrets before those actions; approve workflow before merge. | Validate profiles and definitions; document names and locations only. Show missing credentials fail closed. Risk: credentials or setup block builds. [phase-04.md:66,77,147,193](../../../planning/src/phases/phase-04.md#L66) |
| 04-7 | 04-6; `.github/workflows/native-builds.yml`, trigger tests and native workflow definitions. | Yes. Approve workflow; linkage, credentials and owner-set ceiling precede native runs. | Show UI-only PR triggers no native build and native path triggers one without label; check the label policy and the weekly or manual cadence from D-08 ([decisions.md:83](../../../planning/decisions.md#L83)); the phase page says nightly, so the owner resolves that conflict. Record one build per platform or exact blocker. Risk: quota exhaustion and queue delay. [phase-04.md:78,191-193,199,224-226](../../../planning/src/phases/phase-04.md#L78) |
| 04-8 | 04-6; `docs/pipeline/budget.md` and alert configuration if needed. | Governance if workflow changes. Owner sets ceiling and alert channel; approve any cloud resource or linkage before action. | Record verified allowances, 80% alert, ceiling and first actuals when available; demonstrate configured alert. Risk: historical limits differ from current account. [phase-04.md:79,85-86,149,209](../../../planning/src/phases/phase-04.md#L79) |
| 04-9 | 04-7; simulator strategy note under `docs/pipeline/`. | Non-governance unless governance files change. No simulator provider activation without applicable owner approval. | Attach available S12/S13 measurements and costs; hand choice to Phase 05. Risk: measurements unavailable; record that gap. [phase-04.md:80,138,249-251](../../../planning/src/phases/phase-04.md#L80) |
| 04-10 | 04-7; native workflows, evidence upload configuration and retention documentation. | Yes if GitHub workflow changes. Approve workflow and any deploy, resource or secrets before action. | Inspect retained logs, produced screenshots and checksums; verify retention and redact sensitive data. Risk: logs or Atlas leak secrets. [phase-04.md:81,121,151,227](../../../planning/src/phases/phase-04.md#L81) |

## Tests that prove it

Run `./scripts/check.sh` for docs, the relevant local gate commands and workflow
syntax checks. Use real PR evidence for required checks and preview lifecycle.
Use the phase's positive and negative cases, including missing secrets and a
canary. Record exit codes and redacted output. The human checks the Android
artifact checksum and queue actuals. Do not report a cloud run as passed without
a run ([phase-04.md:154-175,177-195](../../../planning/src/phases/phase-04.md#L154)).

## Risks and riskiest step

The riskiest step is a real preview deploy: stale output or a secret leak can
mislead reviewers or expose a credential. Stop and notify the owner on a leak;
rotation needs owner approval. Check the selected host before relying on its
URL. Native queues, iOS credentials and free-tier allowances can block or delay
04b. Record the blocker and actual costs; do not activate a paid plan
([phase-04.md:213-234](../../../planning/src/phases/phase-04.md#L213),
[APPROVAL-LIST.md:11,14](../../security/APPROVAL-LIST.md#L11)).

## Rejected options

Per-PR native builds, multiple deploy targets for one environment, production
deploys and paid plans are outside this phase's guardrails. Simulator placement
is deferred to Phase 05, not settled here
([phase-04.md:83-87,125-138](../../../planning/src/phases/phase-04.md#L83)).
