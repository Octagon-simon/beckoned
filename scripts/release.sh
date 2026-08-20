#!/usr/bin/env bash
# Usage: npm run release -- [patch|minor|major]
# Bumps the version, commits, tags, and pushes — CI publishes to npm and
# creates a GitHub Release. No manual version editing.
# (Same shape as lacuna's scripts/release.sh: bump, commit, tag, push, let
# CI publish. Keeps one addition over lacuna's own script — a typecheck+
# build gate BEFORE bumping, so a failing build never leaves a dangling
# version bump behind — the same tweak pulpit-ai's release.sh already made
# to this lineage.)
set -euo pipefail

BUMP=${1:-patch}

if [[ ! "$BUMP" =~ ^(patch|minor|major)$ ]]; then
  echo "Usage: npm run release -- [patch|minor|major]"
  exit 1
fi

# Verify clean working tree (staged or unstaged changes block tagging)
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Working tree has uncommitted changes. Commit or stash them first."
  exit 1
fi

# Fail fast BEFORE bumping, so a failed gate never leaves a dangling version bump.
npm run typecheck
npm run build

npm version "$BUMP" --no-git-tag-version >/dev/null
VERSION=$(node -p "require('./package.json').version")

git add package.json package-lock.json
git commit -m "chore: release v${VERSION}"
git tag "v${VERSION}"
git push origin main
git push origin "v${VERSION}"

echo ""
echo "Released v${VERSION} — CI publishes to npm and creates a GitHub Release."
echo "Watch the Actions tab."
