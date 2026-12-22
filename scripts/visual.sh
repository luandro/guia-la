#!/usr/bin/env bash
# Visual-diff baselines (phase 03, task 9; key app pages in phase 05, task 6).
#
# Everything runs inside the pinned Playwright image so fonts, Skia and
# anti-aliasing are identical on every host. Both the built Storybook and the
# exported app are served from that image: stories on port 6106, pages on
# 6107 (see playwright.visual.config.ts). The repo is bind-mounted at
# /work; all node_modules trees are named volumes, so the container's native
# binaries never mix with the host's. The host uid:gid is used for the test
# run, so baselines and build output written back to /work stay owned by the
# caller. Named volumes are keyed by the repo path so concurrent worktrees do
# not share node_modules.
#
#   pnpm visual          compare only (--update-snapshots=none)
#   pnpm visual:update   rewrite baselines (--update-snapshots=all)
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE='mcr.microsoft.com/playwright:v1.65.1-noble@sha256:766137e2d9caad4744187e53cdc89320ba6f2eb57cff097374020944b44dd0a9'
HOST_UID_GID="$(id -u):$(id -g)"

# On a rootless daemon the host user *is* container root (uid 0 maps back to
# the host uid), so `--user <host uid>` would resolve to an unmapped subuid
# and could not write the bind mount. Use the container-side identity that
# maps to the host user; on a rootful daemon that is simply the host uid:gid.
SECURITY_OPTIONS="$(docker info --format '{{json .SecurityOptions}}')"
if [[ "$SECURITY_OPTIONS" == *rootless* ]]; then
  CONTAINER_UID_GID='0:0'
else
  CONTAINER_UID_GID="$HOST_UID_GID"
fi

UPDATE_MODE=none
case "${1:-}" in
  "") UPDATE_MODE=none ;;
  --update) UPDATE_MODE=all ;;
  *) echo "usage: $0 [--update]" >&2; exit 2 ;;
esac

PNPM_VERSION="$(node -p "JSON.parse(require('node:fs').readFileSync('package.json','utf8')).packageManager.split('@').pop()")"

# Root node_modules plus one volume per workspace package: pnpm creates a
# node_modules tree for every workspace project. Volumes keep those trees
# container-native across runs and keep them from leaking into the host
# checkout. Docker volumes are daemon-wide, so without a path key two
# worktrees would share and relink the same trees. Key every name with the
# first 8 hex chars of sha256 of the absolute repo path (computed with node,
# which this script already needs, because stock macOS has no sha256sum).
WORKTREE_KEY="$(node -p "require('node:crypto').createHash('sha256').update(process.argv[1]).digest('hex').slice(0, 8)" "$PWD")"
VOLUME_NAMES=("guia-la-visual-${WORKTREE_KEY}-node-modules")
MOUNT_TARGETS=(/work/node_modules)
for manifest in apps/*/package.json packages/*/package.json tools/*/package.json; do
  [[ -f "$manifest" ]] || continue
  package_dir="${manifest%/package.json}"
  slug="${package_dir//\//-}"
  VOLUME_NAMES+=("guia-la-visual-${WORKTREE_KEY}-${slug}-node-modules")
  MOUNT_TARGETS+=("/work/${package_dir}/node_modules")
done

docker_args=(
  --platform linux/amd64
  --rm
  --ipc=host
  --entrypoint bash
  -v "$PWD:/work"
  -w /work
  -e HOME=/tmp
)

volumes=()
for i in "${!VOLUME_NAMES[@]}"; do
  volumes+=(-v "${VOLUME_NAMES[$i]}:${MOUNT_TARGETS[$i]}")
done

# Docker creates named volumes root-owned. Give the host user write access
# before the real run; only the volume roots are touched, never the bind
# mount itself.
docker run "${docker_args[@]}" "${volumes[@]}" --user root "$IMAGE" \
  -c 'for dir in "$@"; do mkdir -p "$dir"; chown -R '"$CONTAINER_UID_GID"' "$dir"; done' \
  chown "${MOUNT_TARGETS[@]}"

docker run "${docker_args[@]}" "${volumes[@]}" --user "$CONTAINER_UID_GID" \
  -e "PNPM_VERSION=$PNPM_VERSION" -e "UPDATE_MODE=$UPDATE_MODE" "$IMAGE" -c '
set -euo pipefail

# Node 26 in this image no longer ships corepack; npx runs the pnpm version
# pinned in the root packageManager field.
pnpm() { npx --yes "pnpm@$PNPM_VERSION" "$@"; }

pnpm install --frozen-lockfile
pnpm storybook:build
# The app pages (root, places list, place detail) are captured from the
# static export; the second webServer in playwright.visual.config.ts serves
# apps/app/dist. Exporting here keeps the page baselines in the same pinned
# image as the story baselines.
# Generated widget output is git-ignored (Phase 06 unit 06-4b), and this
# container runs on a clean bind mount with no committed output, so compose
# the default profile before exporting.
pnpm compose --profile cotijuba-web
pnpm export:web
pnpm exec playwright test -c playwright.visual.config.ts \
  --update-snapshots="$UPDATE_MODE"
'
