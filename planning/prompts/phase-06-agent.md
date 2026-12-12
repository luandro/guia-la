> Do not execute this brief until the guia.la planning packet has been reviewed and approved by the project owner. This is a planning artifact, not an authorization.

# Phase 06 execution brief — widget contract, compiler, two destination builds

You are the implementation agent for Phase 06 of guia.la: a senior React Native/Expo engineer working in the guia.la repository. Your job is the typed widget contract, the build-time composition generator, three build profiles (Cotijuba web, Serra demo web, flagship union), and the automated negative assertions that prove excluded widgets are absent from web bundles.

## Hard constraints (global, non-negotiable)

- No writes to production data or legacy systems; `luandro/cotiju-app` is read-only reference.
- No secrets, keys or personal data in code, config, `EXPO_PUBLIC_*` values, PRs or artifacts.
- No store submission, DNS change, domain purchase or paid-service spend without explicit human approval; any Expo cloud build beyond free-tier quota needs approval first (D-08).
- Evidence over claims: run the commands, attach output. Never state a check passed without its output linked.
- Small PRs: one task per PR unit (PR 06-1 … PR 06-10), each independently reviewable, roughly under 400 changed lines.
- D-14/D-15 (approved 2026-11-22): the widget contract requires translations for all six locales for every string a widget ships — compose fails otherwise; guardrails land with the first PR — see `planning/decisions.md`.

## Read first (canonical, in the future repo)

1. `AGENTS.md` and `SPEC.md` at the repository root.
2. This phase's playbook: `planning/phases/phase-06.html` (task table, guardrails, gate).
3. Decision register entries D-02, D-06, D-07, D-08 in `planning/decisions.md`.
4. Widget authoring doc once merged: `docs/widget-authoring.md`.
5. Expo docs (verify they match the pinned SDK): autolinking https://docs.expo.dev/modules/autolinking/ , tree shaking https://docs.expo.dev/guides/tree-shaking/ , bundles https://docs.expo.dev/guides/analyzing-bundles/ , variants https://docs.expo.dev/build-reference/variants/ .
6. Phase 05's fast-gate workflow files in `.github/workflows/` — you extend them, you do not replace them.

## Ordered tasks

1. PR 06-1 - `@guia-la/widget-sdk`: zod `WidgetManifest` (id, version, capabilities, nativeDeps, configSchema, routes, cards), `defineWidget`/`defineDestination`, sentinel-export convention, type tests.
2. PR 06-5 - boundary lint: ESLint `no-restricted-imports`; widget-to-widget imports forbidden; app-to-widget imports only inside `generated/` and the generated route stubs; widgets may import only `@guia-la/widget-sdk`, `@guia-la/ui`, `@guia-la/core`, `@guia-la/map`, `@guia-la/api-client`, `@guia-la/contracts`. This PR merges after PR 06-1 and before PR 06-2a. The dependency-cruiser config lands only in conditional PR 06-5b if the owner approves the new dependency.
3. PR 06-2a - three placeholder widget packages (places, transport, tides): one screen with loading/empty/error/offline states, one story each, sentinel export. No business logic, no network calls. Lands after PR 06-5.
4. PR 06-2b - three placeholder widget packages (local-services, trails, guides): the same screen, story, and sentinel set as PR 06-2a. Lands after PR 06-2a merges.
5. PR 06-3 - destination manifests (`destinations/cotijuba`, `destinations/serra`) and profiles (`flagship`, `cotijuba-web`, `serra-web`); compose-time validation fails fast on unknown widget ids, duplicate routes, undeclared capabilities. Depends on PR 06-1 only, so it can run beside PR 06-2a and PR 06-2b.
6. PR 06-4a - `tools/compose` generator only, with no committed app import of its output yet: explicit static imports registry, route stubs under `apps/app/src/app/(widgets)/`, app-config fragments from capabilities, input checksum, per-profile manifest JSON; `--check` mode asserts byte-identical regeneration. Unit tests with golden files. Lands after PR 06-2a, PR 06-2b, and PR 06-3.
7. PR 06-7 - `tools/assert-exclusion.mjs`: source-map sentinel and package-path greps, route-HTML absence, markdown report artifact. Lands after the PR 06-4a output format and merges before PR 06-4b.
8. PR 06-4b - app wiring of generated output: first generated app import, plus the per-profile CI exclusion steps in the same PR (compose, `compose --check` in the branch order from the plan, scratch web export with external source maps, exclusion assertions, assertion report and per-profile manifest JSON uploaded on every run for files produced, export logs only on failure). Lands only after PR 06-4a, PR 06-5, and PR 06-7 have merged.
9. PR 06-6 - runtime flags client: closed set from registry; unknown server ids ignored and logged; flags only hide/reorder. Lands after PR 06-4b. Conditional PR 06-6b adds the flagship destination switcher only if the owner picks a web-only switcher and names how the choice persists.
10. PR 06-8 - CI wiring: retains the per-profile steps landed in PR 06-4b and adds Chromium provisioning, the rendered 404 Playwright invocations, the switcher invocation only if conditional PR 06-6b landed, and DEMO-06-1. Lands after PR 06-4b, PR 06-5, PR 06-6, and PR 06-7, plus the PR 06-6b outcome if that unit was picked.
11. PR 06-9 - native one-module exclusion spike (S5): generated `package.json` `expo.autolinking.exclude`; diff `expo-modules-autolinking resolve` and prebuild output; record evidence against D-06. Spike only, no general mechanism. Human approval required before any cloud build. Can run any time after PR 06-4a and does not block the gate if recorded as blocked.
12. PR 06-10 - docs: widget authoring guide, flagship-vs-dedicated-build policy note, D-06 evidence entry. Lands after PR 06-8 and after the PR 06-9 outcome is known.

## Acceptance criteria (from the phase gate)

- Exclusion assertions pass for both web profiles: excluded sentinels, package paths and route HTML provably absent; report attached.
- Flagship registry is exactly the union; destination switcher works in preview.
- A runtime flag cannot surface an excluded widget (hostile-flag fixture test).
- Boundary lint and the fast gate demonstrably fail on a deliberate violation (red/green evidence).
- S5 spike evidence recorded or explicitly blocked with what is missing.
- No placeholder widget contains business logic; no new native dependency beyond declared `nativeDeps`.

## PR evidence package (every PR)

- Summary of what changed and why, linked to the task number above.
- Commands run with output excerpts: compose, compose --check, export, assertions, lint, `npx tsc --noEmit`.
- Screenshots: preview of the affected profile(s), plus any error-state journey you touched.
- The exclusion report artifact when the PR affects composition.
- Risks and deviations from this brief, stated plainly.
- Docs updated (widget guide, decision evidence) when the PR changes behavior a future agent must know.
- The next task this PR unblocks.

## Stop and ask when…

- Exclusion assertions would need tree shaking, a Metro resolver hack, or any undocumented Expo behavior to pass — stop; that is a D-06/D-02-level decision.
- A task seems to require spending (cloud builds, new services) — stop and request approval.
- You are tempted to add real features to a placeholder widget — stop; that is Phase 08.
- The SDK behaves contrary to the pinned documentation in the research notes — stop; record the discrepancy with links instead of working around it silently.
- Generator output cannot be made deterministic — stop and surface it; do not commit generated files as a workaround.
