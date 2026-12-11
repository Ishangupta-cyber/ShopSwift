# Deployment

ShopSwift runs at **https://shopswift.duckdns.org** on one small AWS EC2 instance (2 vCPU, ~1 GB RAM, Ubuntu). The same machine also hosts another app. Every push to `main` is tested and deployed automatically by GitHub Actions.

## Production architecture

```
 Browser ──HTTPS──▶ System Nginx (shared with another site on the host)
                    • Let's Encrypt certificate, auto-renewed by certbot
                    • HTTP → HTTPS redirect, HSTS
                    • serves the React build from /srv/shopswift/current/client/dist
                    • /api       → least_conn over 127.0.0.1:5001 / :5002 (keepalive)
                    • /socket.io → ip_hash (sticky) + WebSocket upgrade
                          │
          ┌───────────────┼────────────────┐
          ▼               ▼                ▼
   shopswift-api@5001  shopswift-api@5002  shopswift-worker      (systemd, Node 22)
          └───────┬───────┴────────┬───────┘
                  ▼                ▼
       MongoDB Atlas (free tier)   shopswift-redis :6380 (AOF, noeviction,
       source of truth             separate from the other app's Redis)
```

### Why not Docker on this server?

The repo ships a full Docker setup (`docker-compose.yml`, used by CI and for local runs). This particular host had **0.77 GB of free disk** and **~1 GB of RAM** shared with another live app, while the Docker stack needs ~1.5 GB of disk (engine + images + MongoDB). So production uses:

- **systemd** instead of containers: same isolation goals (dedicated units, `MemoryMax`, `ProtectSystem=strict`, auto-restart)
- **MongoDB Atlas** instead of a local database: no disk or RAM used on the host
- **a self-contained release tarball** built in CI (server + production `node_modules` + client build). The server never runs `npm` or a build, and only needs the Node binary (no npm).

On a bigger host, `docker compose up -d` runs the identical app.

## CI/CD pipeline (`.github/workflows/ci-cd.yml`)

| Job | Runs on | Steps |
|---|---|---|
| **Test** | every push and PR | server syntax check · client build · deploy-script syntax · **full Docker smoke test**: Nginx + 3 API replicas + worker + MongoDB + Redis, then checks for health, SPA routing, products, login, wrong password, authenticated request, flash sales, demo admin read-only, and load balancing across 3 replicas |
| **Deploy** | push to `main`, after Test passes | build the release on Linux → upload over SSH (dedicated deploy key, pinned host key) → `deploy.sh` → verify `https://shopswift.duckdns.org/api/health` |

Deploys run one at a time and are never cancelled halfway.

### What `deploy/deploy.sh` does on the server

1. Unpacks the release into `/srv/shopswift/releases/<timestamp>-<sha>` and links the shared `.env`
2. Runs `syncIndexes` against MongoDB (autoIndex is off in production)
3. Switches `current` to the new release **atomically** (rename of a symlink)
4. **Rolling restart:** restarts API `:5001`, waits until `/api/health` is OK, then `:5002`. Nginx keeps serving from the other instance, so users see no downtime.
5. Restarts the worker
6. **Any failed step rolls back** to the previous release and restarts it
7. Keeps the last 3 releases (the disk is small)

## Demo mode

`DEMO_MODE=true` adds "Try as shopper" and "Try as admin (read-only)" buttons, so visitors can explore without signing up:

- The **demo admin** can open every admin page, but every change is refused (`403`). Customer names, emails, addresses and phone numbers are masked for it.
- **Demo shopper** orders are cancelled after 30 minutes by the worker and their stock is returned, so demo traffic never empties the store.
- Demo accounts receive no emails and can't use "log out from all devices" (it would sign out everyone sharing the account).

## Server setup (one time)

```bash
# on the server, from a copy of the repo's deploy/ folder
sudo bash setup-server.sh          # Node binary, Redis :6380, systemd units, Nginx site
nano /srv/shopswift/shared/.env    # secrets: see below
# first deploy happens from CI (or: bash deploy/build-release.sh, then deploy.sh)
sudo certbot --nginx -d shopswift.duckdns.org --redirect
```

`/srv/shopswift/shared/.env` (mode `600`, never in git):

```
NODE_ENV=production
MONGO_URI=mongodb+srv://<user>:<password>@<cluster>/shopswift?retryWrites=true&w=majority
MONGO_MAX_POOL_SIZE=10
REDIS_URL=redis://127.0.0.1:6380
CLIENT_URL=https://shopswift.duckdns.org
COOKIE_SECURE=true
RATE_LIMIT_ENABLED=true
DEMO_MODE=true
JWT_ACCESS_SECRET=<random 48 bytes hex>
JWT_REFRESH_SECRET=<random 48 bytes hex>
SEED_ADMIN_PASSWORD=<strong password, used only when seeding>
```

### GitHub repository secrets

| Secret | Value |
|---|---|
| `EC2_HOST` | the server's Elastic IP |
| `EC2_USER` | `ubuntu` |
| `EC2_SSH_KEY` | private key of a **dedicated** deploy key (its public key is in the server's `authorized_keys`); revoke by removing that line |
| `EC2_KNOWN_HOSTS` | output of `ssh-keyscan -t ed25519 <ip>`, checked against a trusted connection. Pins the server's identity, so CI refuses an impostor |

## Operations

```bash
journalctl -u shopswift-api@5001 -f          # API logs
journalctl -u shopswift-worker -f            # worker (emails, settlement, demo cleanup)
sudo systemctl restart shopswift-api@5001    # one instance
redis-cli -p 6380 info memory                # ShopSwift Redis
ls /srv/shopswift/releases                   # last 3 releases
```

**Manual rollback:** point `current` at an older release and restart the services:

```bash
ln -sfn /srv/shopswift/releases/<older> /srv/shopswift/current.tmp && mv -Tf /srv/shopswift/current.tmp /srv/shopswift/current
sudo systemctl restart shopswift-api@5001 shopswift-api@5002 shopswift-worker
```

## Known limits of this host

- **Disk:** ~0.5 GB free after deploys. Logs are capped by journald, and releases are pruned to 3. Growing the EBS volume (8 → 20 GB, about $1/month) would remove this risk.
- **RAM:** the 3 Node processes use ~115 MB each, with ~380 MB available plus 2 GB of swap. There's room for 2 API instances, not more.
- **Email:** without `SMTP_URL`, emails are only logged by the worker.
