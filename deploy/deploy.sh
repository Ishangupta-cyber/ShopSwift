#!/usr/bin/env bash
# Runs ON the server. Unpacks a release, switches to it atomically, then restarts the
# API instances one at a time (Nginx keeps serving from the other one), so deploys
# cause no downtime. Any failed health check rolls back to the previous release.
#   bash deploy.sh /tmp/shopswift-release.tgz <release-id>
set -euo pipefail

TARBALL="$1"
RELEASE_ID="${2:-$(date +%Y%m%d%H%M%S)}"
APP_DIR=/srv/shopswift
PORTS=(5001 5002)
KEEP_RELEASES=3
NODE=/opt/node/bin/node

REL="$APP_DIR/releases/$RELEASE_ID"
PREV="$(readlink -f "$APP_DIR/current" 2>/dev/null || true)"

log() { echo "[deploy $(date +%T)] $*"; }

healthy() { # port
  for _ in $(seq 30); do
    if curl -fsS -m 2 "http://127.0.0.1:$1/api/health" 2>/dev/null | grep -q '"status":"ok"'; then return 0; fi
    sleep 1
  done
  return 1
}

switch_to() { # release dir: atomic symlink swap (rename is atomic, ln -sfn is not)
  ln -sfn "$1" "$APP_DIR/current.tmp"
  mv -Tf "$APP_DIR/current.tmp" "$APP_DIR/current"
}

rollback() {
  log "FAILED: $1"
  if [ -n "$PREV" ] && [ -d "$PREV" ] && [ "$PREV" != "$REL" ]; then
    log "rolling back to $(basename "$PREV")"
    switch_to "$PREV"
    for p in "${PORTS[@]}"; do sudo systemctl restart "shopswift-api@$p"; done
    sudo systemctl restart shopswift-worker
  fi
  exit 1
}

log "unpacking release $RELEASE_ID"
rm -rf "$REL" && mkdir -p "$REL"
tar -xzf "$TARBALL" -C "$REL"
rm -f "$TARBALL"
chmod 755 "$REL"   # Nginx (www-data) must be able to traverse into the release

# the frontend is served straight from disk by Nginx: make sure it can read it
sudo -u www-data test -r "$REL/client/dist/index.html" \
  || rollback "Nginx (www-data) cannot read client/dist/index.html"

# the app loads .env itself (dotenv); systemd also reads it via EnvironmentFile
ln -sfn "$APP_DIR/shared/.env" "$REL/server/.env"

log "syncing MongoDB indexes"
(cd "$REL/server" && NODE_ENV=production "$NODE" src/scripts/syncIndexes.js) || rollback "index sync"

log "switching current -> $RELEASE_ID"
switch_to "$REL"

for p in "${PORTS[@]}"; do
  log "restarting API :$p"
  sudo systemctl restart "shopswift-api@$p"
  healthy "$p" || rollback "API :$p did not become healthy"
  log "API :$p healthy"
done

log "restarting worker"
sudo systemctl restart shopswift-worker
sleep 3
sudo systemctl is-active --quiet shopswift-worker || rollback "worker did not stay up"

log "removing old releases (keeping $KEEP_RELEASES)"
ls -1dt "$APP_DIR"/releases/*/ | tail -n +$((KEEP_RELEASES + 1)) | xargs -r rm -rf

log "deployed $(cat "$REL/REVISION" 2>/dev/null | cut -c1-7) successfully"
