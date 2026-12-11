#!/usr/bin/env bash
# One-time (idempotent) setup of a Ubuntu host for ShopSwift. Run with sudo from the
# repo's deploy/ folder:  sudo bash setup-server.sh
#
# Installs: the Node.js binary, a dedicated Redis instance, systemd units, the Nginx site.
# Does not touch other apps on the host. Secrets go in /srv/shopswift/shared/.env.
set -euo pipefail

NODE_VERSION="${NODE_VERSION:-22.24.0}"
APP_DIR=/srv/shopswift
APP_USER="${APP_USER:-ubuntu}"
HERE="$(cd "$(dirname "$0")" && pwd)"

echo "==> Node.js $NODE_VERSION (binary only, no npm: releases ship their node_modules)"
if ! /opt/node/bin/node -v 2>/dev/null | grep -qx "v$NODE_VERSION"; then
  tmp="$(mktemp -d)"
  curl -fsSL "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-linux-x64.tar.xz" \
    | tar -xJ -C "$tmp" --strip-components=1 "node-v$NODE_VERSION-linux-x64/bin/node"
  install -D -m 0755 "$tmp/bin/node" /opt/node/bin/node
  rm -rf "$tmp"
fi
/opt/node/bin/node -v

echo "==> app directories"
install -d -o "$APP_USER" -g "$APP_USER" "$APP_DIR" "$APP_DIR/releases" "$APP_DIR/shared"
if [ ! -f "$APP_DIR/shared/.env" ]; then
  install -m 0600 -o "$APP_USER" -g "$APP_USER" /dev/null "$APP_DIR/shared/.env"
  echo "    created empty $APP_DIR/shared/.env: fill it in before the first deploy"
fi

echo "==> dedicated Redis on 127.0.0.1:6380"
command -v redis-server >/dev/null || apt-get install -y --no-install-recommends redis-server
install -m 0640 -o redis -g redis "$HERE/redis/shopswift.conf" /etc/redis/shopswift.conf

echo "==> systemd units"
install -m 0644 "$HERE"/systemd/*.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now shopswift-redis
systemctl enable shopswift-api@5001 shopswift-api@5002 shopswift-worker

echo "==> Nginx site"
install -m 0644 "$HERE/nginx/shopswift.conf" /etc/nginx/sites-available/shopswift
ln -sfn /etc/nginx/sites-available/shopswift /etc/nginx/sites-enabled/shopswift
nginx -t   # never reload a broken config: other sites share this Nginx
systemctl reload nginx

echo "==> done. Next: fill $APP_DIR/shared/.env, deploy a release, then:"
echo "    sudo certbot --nginx -d shopswift.duckdns.org --redirect"
