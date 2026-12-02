#!/usr/bin/env bash
# Pre-flight for the gitleaks pull request scan. Usage:
#   gitleaks-pr-guard.sh <base-sha> <head-sha>
# Env for the approval lookup: GITHUB_REPOSITORY, PR_NUMBER, REPO_OWNER, GH_TOKEN.
#
# 1. Fails closed (non-zero) when either sha is empty or not a commit: gitleaks
#    would otherwise scan an empty range and exit 0.
# 2. A PR must not control the rules it is scanned with. The guarded changes are
#    .gitleaksignore and .gitleaks.toml at any depth, anything under scripts/ci/
#    (these gate scripts run from the PR checkout), and any added line carrying
#    the gitleaks inline allow directive. They pass only when an issue comment on
#    the PR by the repository owner (login compared case-insensitively) has a
#    line exactly "gitleaks-config-approved <full 40-char head sha>" for the head
#    being scanned. A later push changes the sha and voids the approval.
#    Any API, git or parse error fails closed.
# Agents share the owner's gh login and must never post that line.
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

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# Temp files, not process substitution: a failing git diff (for example no
# merge base) must fail the script, not look like an empty diff.
git diff --name-only -z "$base...$head" -- > "$tmp/names"
git diff -U0 --no-color "$base...$head" -- > "$tmp/patch"

reason=""
while IFS= read -r -d '' path; do
  case "${path##*/}" in
    .gitleaksignore | .gitleaks.toml)
      reason="$path"
      break
      ;;
  esac
  case "$path" in
    scripts/ci/*)
      reason="$path"
      break
      ;;
  esac
done < "$tmp/names"

if [ -z "$reason" ]; then
  directive='gitleaks:''allow'
  if grep -E '^\+' "$tmp/patch" | grep -vE '^\+\+\+ ' | grep -qF -- "$directive"; then
    reason="an added inline allow directive"
  fi
fi

if [ -z "$reason" ]; then
  echo "gitleaks guard: range $base..$head resolved, no guarded change"
  exit 0
fi

approval="gitleaks-config-approved"
deny="gitleaks guard: this PR changes $reason. A PR must not change the rules it is scanned with; the change needs owner review. The repository owner posts the comment line '$approval $head' for the exact head after reviewing it, then re-runs this job."

repo="${GITHUB_REPOSITORY:-}"
pr="${PR_NUMBER:-}"
owner="${REPO_OWNER:-}"
if [ -z "$repo" ] || [ -z "$pr" ] || [ -z "$owner" ]; then
  echo "$deny" >&2
  exit 1
fi

if ! printf '%s' "$head" | grep -Eq '^[0-9a-f]{40}$'; then
  echo "gitleaks guard: head must be a full 40-char sha for approval; failing closed. $deny" >&2
  exit 1
fi

if ! gh api --paginate --slurp "repos/$repo/issues/$pr/comments" > "$tmp/comments"; then
  echo "gitleaks guard: could not read PR comments; failing closed. $deny" >&2
  exit 1
fi

if ! approved="$(jq -r --arg line "$approval $head" --arg owner "$owner" '
  flatten
  | any(.[];
      (((.user.login // "") | ascii_downcase) == ($owner | ascii_downcase))
      and ((.body // "") | split("\n") | map(rtrimstr("\r")) | any(. == $line)))
  | if . then "yes" else "no" end' "$tmp/comments")"; then
  echo "gitleaks guard: could not parse PR comments; failing closed. $deny" >&2
  exit 1
fi

if [ "$approved" != "yes" ]; then
  echo "$deny" >&2
  exit 1
fi

echo "gitleaks guard: change to $reason approved by the repository owner for $head"
