#!/usr/bin/env bash
# One check command for this repo. Exits non-zero on any failure.
# Agents run it before reporting done; pre-commit and CI run it too.
set -euo pipefail
cd "$(dirname "$0")/.."
./scripts/check-docs.sh
bash ./scripts/check-legacy.sh
python3 -I planning/tools/build.py >/dev/null
python3 -I planning/tools/check.py
bash ./scripts/hooks/test-hooks.sh

# Workspace checks (Phase 02): only when dependencies are installed, so the
# docs-only checks above still work on a fresh clone before `pnpm install`.
# A skipped workspace run must not end with the same line as a full run, so
# an agent cannot read a docs-only pass as a code pass (issue #148).
if [ "${CHECK_DOCS_ONLY:-}" = "1" ]; then
  echo "note: CHECK_DOCS_ONLY=1 — workspace checks left to the per-file hooks and pre-push."
  echo "check: OK (docs only; workspace checks skipped)"
elif [ -d node_modules ] && command -v pnpm >/dev/null 2>&1; then
  pnpm check
  echo "check: OK"
else
  echo "note: node_modules missing (or no pnpm) — workspace checks skipped."
  echo "note: run 'pnpm install --frozen-lockfile && ./scripts/check.sh' to run them."
  echo "check: OK (docs only; workspace checks skipped)"
fi
