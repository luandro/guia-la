#!/usr/bin/env bash
# Decides whether the dependency-review action applies to this run.
# Usage: dependency-review-applies.sh <event-name> <base-sha> <head-sha>
# Prints "applies=true|false" and a reason line on stdout, one per line, so a
# workflow step can append both lines to $GITHUB_OUTPUT. It never fails on
# "not applicable": the job must succeed so the Fast gate's all-success rule
# does not see a skipped job. A git error fails the script (closed).
set -euo pipefail

event="${1:?event name}"
base="${2:-}"
head="${3:-}"

if [ "$event" != "pull_request" ]; then
  echo "applies=false"
  echo "reason=not a pull_request event ($event): no base to compare"
  exit 0
fi

if [ -z "$base" ] || [ -z "$head" ]; then
  echo "pull_request event without base/head sha" >&2
  exit 1
fi

# Three-dot: the PR's own changes since the merge base, not main's later
# changes. -z keeps non-ASCII paths unquoted; a git error fails the script.
list="$(mktemp)"
trap 'rm -f "$list"' EXIT
git diff --name-only --no-renames -z "$base...$head" -- > "$list"

# Manifests and lockfiles dependency review understands, plus workflow files
# (the action also reviews GitHub Actions versions).
pattern='(^|/)(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|package-lock\.json|yarn\.lock)$|^\.github/(workflows|actions)/'

while IFS= read -r -d '' path; do
  if [[ "$path" =~ $pattern ]]; then
    echo "applies=true"
    echo "reason=manifest, lockfile or workflow file changed"
    exit 0
  fi
done < "$list"

echo "applies=false"
echo "reason=no manifest or lockfile changed"
