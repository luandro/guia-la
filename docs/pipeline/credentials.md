# Pipeline credentials

Credential inventory for the CI and native build pipeline. This file records
names, locations and owners only. It never records a value, and no value may
be copied into it.

Profiles and Expo Workflows live in `apps/app/eas.json` and
`apps/app/.eas/workflows/`. The budget and cadence decisions are D-08 and
D-16 in `planning/decisions.md`; the phase plan is
`docs/features/phase-04-ci/plan.md`.

## Inventory

| Name | What it is | Where it lives | Who creates it | Used by | Status |
| --- | --- | --- | --- | --- | --- |
| `EXPO_TOKEN` | Expo access token for the EAS CLI | GitHub Actions secret `EXPO_TOKEN` (repository Settings > Secrets and variables > Actions) | Owner, from the Expo account access-token page | EAS CLI in GitHub Actions (04-7); a local `eas workflow:run` uses the owner's `eas login` session instead | not yet created |
| `CLOUDFLARE_API_TOKEN` | Cloudflare API token for Workers deploys; paired with the non-secret `CLOUDFLARE_ACCOUNT_ID` repository variable | GitHub Actions secret `CLOUDFLARE_API_TOKEN`; the account id is a repository variable, not a secret | Owner, in the `luandro` Cloudflare account | Web preview workflows (04-2, 04-3), if Workers previews are used | not yet created |
| `CLAUDE_CODE_OAUTH_TOKEN` | Claude Code OAuth token for the RevEngine review workflow | GitHub Actions secret `CLAUDE_CODE_OAUTH_TOKEN` | Owner, with `claude setup-token` | `.github/workflows/review.yml` | exists |
| `extra.eas.projectId` | Expo project identifier; not secret, but it records an account linkage | `apps/app/app.config.ts` (written by `eas init`) | Owner, by running `eas init` against the free Expo organization | EAS builds and workflows | not yet created |
| GitHub repo link in the Expo dashboard | Repo-to-Expo link that enables `on.push` and `on.pull_request` in Expo Workflows | Expo dashboard project settings | Owner | Not used: the Expo Workflows here are manual-only | not needed |
| Android upload keystore | Signing key for Android builds | EAS-managed; generated on the first Android build and stored by Expo, never in this repo | EAS, in the owner's Expo account. Inferred, not verified: EAS may not generate it in a non-interactive run, so the first build may need an interactive `eas credentials` by the owner | Android device builds | not yet created |
| Apple credentials | Apple Developer account, certificates and provisioning profiles | Apple Developer account and the EAS credentials store | Owner | Real-device iOS and TestFlight builds; simulator builds need none | not needed |

Apple credentials stay `not needed` until the owner decides on the Apple
Developer Program ($99/year); iOS simulator builds do not use them. The
GitHub repo link stays `not needed` while the Workflows have no `on` key.

## Rules

- A credential value never appears in this repository, in logs, in PR text or
  in an agent prompt. Agents reference names only.
- An agent stops and asks the owner when a PR first needs a credential
  (D-16). Creating a secret, linking an account and changing a plan are owner
  actions.
- Missing secrets fail closed. Guard scripts call
  `scripts/require-env.sh NAME...`, which exits 1 and names what is absent.
- Check existing secret names, never values, with `gh secret list`.
- Current state (2026-12-01): only `CLAUDE_CODE_OAUTH_TOKEN` exists.
