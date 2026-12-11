# Intent: Phase 04 CI on free tiers

- **Problem:** Reviewers need a running PR preview and evidence tying each
  artifact to its commit. Native builds have limited free capacity. The phase
  therefore separates the required web gate from budget-capped native builds
  ([phase-04.md:15-24](../../../planning/src/phases/phase-04.md#L15)).
- **Outcome:** 04a supplies a fast PR gate, a live web preview, a QA comment,
  provenance and bundle secret checks. 04b supplies selective native builds,
  checksums, retained evidence and a budget record. The phase exit distinguishes
  the required web result from the native result
  ([phase-04.md:68-87](../../../planning/src/phases/phase-04.md#L68),
  [phase-04.md:197-211](../../../planning/src/phases/phase-04.md#L197),
  [roadmap.md:17](../../roadmap.md#L17)).
- **Affected users and systems:** PR reviewers use preview and artifact links;
  the owner approves sensitive actions and checks native evidence. GitHub Actions,
  the web export and Expo builds produce the evidence
  ([phase-04.md:17-23](../../../planning/src/phases/phase-04.md#L17),
  [phase-04.md:154-166](../../../planning/src/phases/phase-04.md#L154)).
- **Constraints:** D-08 status: **approved — by the owner on 2026-11-21: all
  free tiers for now. No Workers Paid, no Expo Starter. Upgrading is a new owner
  decision** ([decisions.md:81-85](../../../planning/decisions.md#L81)). Every
  change to `.github/workflows/` needs recorded owner approval before merge
  (since 2026-12-11, D-24's standing approval covers it within its stop list);
  every deploy, secret action or account linkage needs recorded owner approval
  before the action ([APPROVAL-LIST.md:3-6,11,18,20](../../security/APPROVAL-LIST.md#L3),
  [phase-04.md:230-234](../../../planning/src/phases/phase-04.md#L230)). No
  production deploy, DNS change or store submission is planned. Never put secret
  values in logs, comments or artifacts
  ([phase-04.md:116-133](../../../planning/src/phases/phase-04.md#L116)).
  D-14 status: **approved — by the owner on 2026-11-22. The i18n library is
  chosen by a Phase 02 spike.** All six locales are required
  ([decisions.md:112-114](../../../planning/decisions.md#L112)). D-15 status:
  **approved — by the owner on 2026-11-22.** Its gates and red/green evidence
  apply ([decisions.md:121-126](../../../planning/decisions.md#L121)).
- **Open questions:** Which free preview host and account will the owner approve?
  What are the actual GitHub allowance and native build times? What Apple
  credentials are needed? The phase leaves simulator choice to Phase 05
  ([phase-04.md:58-66](../../../planning/src/phases/phase-04.md#L58),
  [phase-04.md:80](../../../planning/src/phases/phase-04.md#L80)).
