#!/usr/bin/env bash
# Fail closed when a required secret name is absent from the environment.
# Names only: this script never prints a value, so it is safe in CI logs.
# Usage: scripts/require-env.sh NAME [NAME...]
set -euo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: scripts/require-env.sh NAME [NAME...]" >&2
  exit 2
fi

missing=0
present=0
for name in "$@"; do
  if [ -n "${!name:-}" ]; then
    present=$((present + 1))
  else
    echo "require-env: missing required secret ${name} — the owner creates it in GitHub (Settings > Secrets and variables > Actions); see docs/pipeline/credentials.md" >&2
    missing=$((missing + 1))
  fi
done

if [ "$missing" -gt 0 ]; then
  exit 1
fi

echo "require-env: OK — ${present} name(s) present"
