#!/usr/bin/env bash
# Pre-flight for the gitleaks pull request scan. Usage:
#   gitleaks-pr-guard.sh <base-sha> <head-sha>
# Fails closed (non-zero) when either sha is empty or does not resolve to a
# commit: gitleaks would otherwise scan an empty range and exit 0. Also fails
# when the PR changes a gitleaks config or allowlist (.gitleaksignore,
# .gitleaks.toml at any depth), because the PR would then control the rules
# it is scanned with, unless the latest "gitleaks-config-approved" label event
# on the PR is a "labeled" by the repository owner (queried live through
# gh api; env GITHUB_REPOSITORY, PR_NUMBER, REPO_OWNER, GH_TOKEN).
set -euo pipefail

base="${1:-}"
head="${2:-}"

if [ -z "$base" ] || [ -z "$head" ]; then
  echo "gitleaks guard: base or head sha is empty; refusing to scan an empty range" >&2
  exit 1
fi

for sha in "$base" "$head"; do
  if ! git cat-file -e "${sha}^{commit}" 2>/dev/null; then
    echo "gitleaks guard: $sha does not resolve to a commit; refusing to scan" >&2
    exit 1
  fi
done

changed_config=""
while IFS= read -r -d '' path; do
  case "${path##*/}" in
    .gitleaksignore | .gitleaks.toml)
      changed_config="$path"
      break
      ;;
  esac
done < <(git diff --name-only -z "$base...$head" --)

if [ -n "$changed_config" ]; then
  label="gitleaks-config-approved"
  deny="gitleaks guard: this PR changes $changed_config. A PR must not change the rules it is scanned with; the change needs owner review (the repository owner adds the label '$label', then re-runs this job)."
  repo="${GITHUB_REPOSITORY:-}"
  pr="${PR_NUMBER:-}"
  owner="${REPO_OWNER:-}"
  if [ -z "$repo" ] || [ -z "$pr" ] || [ -z "$owner" ]; then
    echo "$deny" >&2
    exit 1
  fi
  # Query live: a re-run reuses the old event payload, so its labels are stale.
  # Any API or parse error fails closed.
  if ! events="$(gh api --paginate --slurp "repos/$repo/issues/$pr/events")"; then
    echo "gitleaks guard: could not read PR events; failing closed. $deny" >&2
    exit 1
  fi
  if ! approved="$(printf '%s' "$events" | jq -r --arg label "$label" --arg owner "$owner" '
    flatten
    | map(select((.event == "labeled" or .event == "unlabeled") and .label.name == $label))
    | last
    | if . != null and .event == "labeled" and ((.actor.login // "") | ascii_downcase) == ($owner | ascii_downcase)
      then "yes" else "no" end')"; then
    echo "gitleaks guard: could not parse PR events; failing closed. $deny" >&2
    exit 1
  fi
  if [ "$approved" != "yes" ]; then
    echo "$deny" >&2
    exit 1
  fi
  echo "gitleaks guard: $changed_config change approved by the repository owner via label '$label'"
fi

echo "gitleaks guard: range $base..$head resolved, no gitleaks config change"
