# Pipeline budget

Phase 04, PR 04-8. Decisions: [D-08](../../planning/decisions.md) (free tiers
only) and [D-16](../../planning/decisions.md) (Phase 04 pipeline choices).

## Ceiling

**$0 a month.** Owner decision D-16 (2026-12-01): free tiers only, no paid plan.
Activating Expo Starter ($19/month), Workers Paid ($5/month) or any other paid
plan needs a new owner decision, recorded in `planning/decisions.md`
([approval list](../security/APPROVAL-LIST.md)).

The free plans below cannot bill overage: past a limit the service refuses
the request. So the risk is running out, not a charge. The alert exists to
warn before a month's native builds run out.

## Allowances

Verified on 2026-12-01 from the pages linked. Recheck when a limit seems wrong:
historical limits in older notes differ from current ones.

| Service | Free allowance | When exceeded | Source |
| --- | --- | --- | --- |
| EAS Build | 15 Android + 15 iOS builds per month, low-priority queue (the pricing page's plain-text version notes "wait times of 90+ minutes" at peak), 45-minute build timeout | New builds are refused until the 1st of the next calendar month; "Free plan accounts do not incur overage charges" | [pricing](https://expo.dev/pricing) ([plain text](https://expo.dev/pricing.md)), [billing FAQ](https://docs.expo.dev/billing/faq/) |
| EAS Workflows | 60 CI/CD minutes per month; build jobs use the 15 + 15 builds; no Maestro jobs on Free | Refused | [pricing](https://expo.dev/pricing) |
| EAS Update | 1,000 monthly active users | No overage on Free | [pricing](https://expo.dev/pricing) |
| Expo Hosting | 100,000 requests per month | Refused | [pricing](https://expo.dev/pricing) |
| Cloudflare Workers | 100,000 requests per day, 10 ms CPU per invocation; resets at midnight UTC | Error 1027 (or 429 for `run_worker_first` asset routes) | [limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Workers Static Assets | Asset requests "free and unlimited"; no storage charge | n/a | [billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) |
| D1 | 5 million rows read and 100,000 rows written per day; 5 GB total, 500 MB per database | Queries fail until the daily reset | [pricing](https://developers.cloudflare.com/d1/platform/pricing/) |
| GitHub Actions | Standard runners "free and unlimited" on public repositories, macOS included; logs and artifacts kept 90 days by default | n/a | [runners](https://docs.github.com/en/actions/concepts/runners/github-hosted-runners), [billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) |

For reference only (not allowed under the ceiling): paid EAS builds cost $1
(Android medium) to $4 (iOS large) each; Starter is $19/month with $45 of
build credit ([usage-based pricing](https://docs.expo.dev/billing/usage-based-pricing/)).

## What spends the EAS allowance

[`native-builds.yml`](../../.github/workflows/native-builds.yml) is the only
pipeline route to a native build (D-16). Each trigger spends one Android and
one iOS simulator build:

- The weekly schedule (Mondays): 4 or 5 per platform per month.
- The `native` label, a native path change, or a manual dispatch (one platform or
  both): the remaining 10 or 11.

A build started from a laptop (`eas build`) or the Expo dashboard spends the
same allowance and is not counted by the alert below.

## Alert at 80%

[`budget-alert.yml`](../../.github/workflows/budget-alert.yml) runs daily at
06:41 UTC and on manual dispatch (dry run by default). It runs
`tools/budget-alert/budget.mjs`, which:

1. Lists the Native builds runs created since 31 days before the month start,
   and every attempt's jobs (`filter=all`), with the workflow token. No Expo
   secret is needed. The lookback covers re-runs, which GitHub allows for 30
   days.
2. Counts per platform the build jobs whose `Submit the EAS build` step
   succeeded and completed inside the month. The submit time decides, not when
   the run was created, and each submitted re-run attempt counts.
3. At 12 of 15 (80%, rounded up) on either platform, opens the issue
   "Budget alert: EAS builds YYYY-MM" labelled `budget`. A later run comments on
   that issue only when the counts changed. Closing the issue acknowledges the
   alert: no second issue opens that month, and later changes still comment on
   it.
4. Fails the job when the GitHub API cannot be read, rather than report zero.
5. Runs one at a time (a `concurrency` group), and a manual dry run writes
   nothing to the repository.

The month is the UTC calendar month. Expo says the quota resets "on the first
day of the next calendar month" without naming a time zone, so UTC is an
inference (open question).

Limits of this count: it is a lower bound. It misses builds started outside
the workflow, and a submitted build that EAS later rejects still counts. The
EAS dashboard (or `eas account:usage`, which needs `EXPO_TOKEN`) is
authoritative. Once `EXPO_TOKEN` exists, reading usage from EAS directly is a
possible follow-up.

Not yet alerted: preview-host requests (D-16 names them). The preview host
(PRs 04-2 to 04-4) is not deployed. Workers Static Assets requests are free and
unlimited, so an alert is only needed if the preview ends up on Expo Hosting
(100,000 requests a month) or on a Worker script.

## Actuals

Append one line per month once builds run. Source: the budget alert run log,
plus the EAS dashboard.

| Month | Android | iOS | Notes |
| --- | --- | --- | --- |
| 2026-12 | 0 | 0 | No build submitted yet: `EXPO_TOKEN` and `eas init` are owner actions (see [credentials](credentials.md)). The PR #40 label demo stopped at the missing secret, before any submit. |
