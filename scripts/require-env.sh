#!/usr/bin/env bash
# Fail closed when a required secret name is absent from the environment.
# Names only: this script never prints a value, so it is safe in CI logs.
# Usage: scripts/require-env.sh NAME [NAME...]
set -euo pipefail

if [ "$#" -eq 0 ]; then
  echo "usage: scripts/require-env.sh NAME [NAME...]" >&2
  exit 2
fi

# Validate every name before any expansion: bash evaluates code inside an
# array subscript during ${!name}, so a name like x[$(cmd)] would run cmd.
for name in "$@"; do
  if ! [[ "$name" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]]; then
    echo "require-env: invalid name (expected [A-Za-z_][A-Za-z0-9_]*)" >&2
    exit 2
  fi
done

# Read the exported environment only (printenv), never shell parameters: an
# indirect ${!name} would see this script's own variables and bash's
# (missing, present, BASH_VERSION) and report an unset secret as present.
missing=0
present=0
for name in "$@"; do
  if [ -n "$(printenv -- "$name" || true)" ]; then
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
