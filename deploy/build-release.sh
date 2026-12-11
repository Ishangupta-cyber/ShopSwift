#!/usr/bin/env bash
# Builds a self-contained release tarball: server code + production node_modules +
# the built React app. The server never runs npm or a build step.
#   bash deploy/build-release.sh [output.tgz]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$ROOT/shopswift-release.tgz}"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

echo "==> server (production dependencies only)"
mkdir -p "$STAGE/server"
cp -r "$ROOT/server/package.json" "$ROOT/server/package-lock.json" "$ROOT/server/src" "$STAGE/server/"
(cd "$STAGE/server" && npm ci --omit=dev --no-audit --no-fund --loglevel=error)

echo "==> client build"
(cd "$ROOT/client" && npm ci --no-audit --no-fund --loglevel=error && npm run build --silent)
mkdir -p "$STAGE/client"
cp -r "$ROOT/client/dist" "$STAGE/client/dist"

echo "==> deploy script"
cp "$ROOT/deploy/deploy.sh" "$STAGE/deploy.sh"

git -C "$ROOT" rev-parse HEAD > "$STAGE/REVISION" 2>/dev/null || echo unknown > "$STAGE/REVISION"
# mktemp -d creates the folder as 0700 and tar stores that mode for "./", which would
# make the release root unreadable for Nginx (www-data) on the server
chmod 755 "$STAGE"
tar -czf "$OUT" -C "$STAGE" .
echo "==> $OUT ($(du -h "$OUT" | cut -f1))"
