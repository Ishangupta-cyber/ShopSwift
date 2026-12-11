# ⚡ ShopSwift

[![CI/CD](https://github.com/Ishangupta-cyber/ShopSwift/actions/workflows/ci-cd.yml/badge.svg)](https://github.com/Ishangupta-cyber/ShopSwift/actions/workflows/ci-cd.yml)

### 🔗 Live demo: **https://shopswift.duckdns.org**
No sign-up needed: click **"Try as shopper"** or **"Try as admin (read-only)"** in the banner.

A full-stack **MERN e-commerce platform** built with flash sales in mind: high read traffic, limited stock, and many buyers competing for the same items.

> **Status:** All 5 phases complete: core MERN, performance (indexing, caching, load tests), system design (flash sales, rate limiting, background jobs, live updates), DevOps (Docker, Nginx load balancing) and deployment (AWS EC2, HTTPS, GitHub Actions CI/CD). See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Quick start (Docker)

```bash
cp .env.example .env              # set your own JWT secrets
docker compose up -d --build      # MongoDB, Redis, 3 API replicas, worker, Nginx
docker compose run --rm migrate node src/seed.js --fresh    # demo data
```
Open **http://localhost:8080** and click **Try as shopper** / **Try as admin**, or log in as `admin@shopswift.dev` with the `SEED_ADMIN_PASSWORD` from `.env` (`admin123` in the example).

## Architecture

```
                         ┌──────────────────────────────────────────┐
  Browser ──:8080──▶     │  Nginx (web)                             │
                         │  • React build, gzip, immutable assets   │
                         │  • /api      → least_conn + keepalive    │
                         │  • /socket.io → ip_hash (sticky) + WS    │
                         └──────┬───────────────┬───────────────┬───┘
                                ▼               ▼               ▼
                            API #1          API #2          API #3     (Express, stateless,
                                └───────┬───────┴───────┬───────┘       scale with --scale api=N)
                                        ▼               ▼
                     MongoDB (source of truth)    Redis (AOF): cache · rate limits ·
                     orders, products, users      flash-sale stock (Lua) · BullMQ ·
                                        ▲         Socket.io adapter
                                        │               ▲
                                        └──── Worker ───┘   emails · flash-sale settlement
```
Every API replica is stateless: sessions are JWTs, while counters, cache and live-event fan-out live in Redis. That's why adding replicas needs no code changes.

## Performance at a glance

Measured with k6 on 50,000 products, one Node.js process ([full report](docs/PERFORMANCE.md)):

| | No indexes, no cache | + MongoDB indexes | + Redis cache |
|---|---|---|---|
| **Max throughput** | 63 req/s | 462 req/s | **1,305 req/s** (20.7×) |
| **p95 latency** (100 shoppers) | 2,399 ms | 48.9 ms | **6.7 ms** |
| **Docs scanned per listing page** | 50,016 | 12 | 0 (cache hit) |
| **Cache hit rate** | — | — | 97.7% |

**Flash-sale rush:** 500 buyers clicking "Buy now" at the same moment for 50 units → **exactly 50 orders, 0 oversold, 0 errors**, and 0 MongoDB queries from the 450 losing requests ([details](docs/PERFORMANCE.md#4-flash-sale-under-a-rush-k6)).

**Horizontal scaling (Docker, through Nginx):** 1 → 3 API replicas raised browsing capacity from 1,008 to **1,787 req/s**. Killing a replica mid-traffic: **0 of 14,837 requests failed** ([details](docs/PERFORMANCE.md#7-containers-and-horizontal-scaling-phase-4)).

## Features

**Shop**
- Product catalog with search, category and price filters, sorting and pagination (filters are kept in the URL)
- Product pages with live stock indicators ("Only 3 left")
- Persistent server-side cart with stock validation
- Checkout with shipping address, GST and free-shipping rules
- Order history, order details, mock card payment, cancellation
- **⚡ Flash sales:** countdown timers, live "X left" stock bars over WebSockets, one-click buying, per-customer limits
- Order confirmation and status emails, sent in the background

**Admin panel**
- Dashboard: revenue, order counts by status, low-stock alerts, recent orders
- Product management: create, edit, deactivate and reactivate
- Order management with an enforced status workflow (`pending → paid → shipped → delivered`)
- User management: promote or demote admins
- Flash-sale management: schedule sales, reserve stock, cancel; unsold units return to stock automatically
- Background queue monitoring (`GET /api/admin/queues`)

**Demo mode** (for visitors and recruiters)
- One-click **shopper** and **read-only admin** accounts: no sign-up
- The demo admin can see everything but change nothing; customer data is masked for it
- Demo orders cancel themselves after 30 minutes so the store never runs dry

## Engineering highlights

| Problem | Solution |
|---|---|
| Two users buying the last item at the same time | Stock is reserved with a conditional atomic update (`findOneAndUpdate({ stock: { $gte: qty } }, { $inc: { stock: -qty } })`). If any item in the order fails, earlier reservations are rolled back. Tested with 10 concurrent buyers on 3 units: exactly 3 orders succeeded and stock never went below 0. |
| Price tampering from the client | Order prices are always read from the database and totals are calculated on the server. |
| Secure auth | Short-lived JWT access token kept in memory, plus a rotating refresh token in an `httpOnly`, `SameSite=strict` cookie. `tokenVersion` allows "log out from all devices". |
| Many parallel 401s when the token expires | The Axios interceptor shares one in-flight refresh request, then retries the queued calls. |
| Double cancellation restocking twice | The status flip is an atomic compare-and-set, so stock is restored once. |
| Old orders changing when a product is edited | Order items store a snapshot of name, price and image. Products are soft-deleted. |
| Slow listings at scale | Compound indexes designed with the ESR rule (Equality, Sort, Range) for every listing query, and a weighted text index instead of `$regex`. Measured with `explain()`: 13–19× faster queries, 96% fewer documents examined. |
| Repeated identical reads | Redis cache-aside with O(1) invalidation through versioned keys, TTL jitter, and request coalescing (50 concurrent cold requests → ~1 DB query). Fails open: if Redis goes down, the API keeps serving from MongoDB. |
| Thousands of buyers rushing a flash sale | Redis is the gatekeeper: one atomic **Lua script** checks the sale window, per-customer limit and stock, then decrements. Only winners write to MongoDB; losers cost one Redis call. Unsold units are returned by a delayed BullMQ job, backed by a MongoDB sweep, and settlement is idempotent. If Redis loses its data, sale state is rebuilt from orders. |
| Out-of-order live updates | Every stock change bumps a version in the same Lua script; clients drop stale Socket.io events. The Redis adapter delivers events across API instances. |
| Brute force and abuse | **Sliding-window rate limiter** in one Lua script on a Redis sorted set (shared clock via Redis `TIME`): 10 login attempts per 15 min per IP+email, 5 sign-ups/hour/IP, 300 req/min/IP, plus per-user limits on checkout and flash claims. |
| Slow third-party email in the checkout path | Orders enqueue a **BullMQ** job and return immediately. A separate worker sends emails with 5 retries and exponential backoff. Idempotent job IDs prevent duplicates. |
| CPU hot spot found by profiling | `jsonwebtoken` re-parsed the secret through OpenSSL on every request. Pre-built `KeyObject`s made token verification **19× faster**, and the API is locked to HS256 (blocks alg-confusion attacks). |
| An instance crashing under load | Nginx retries in-flight idempotent requests on a healthy replica and takes the dead one out of rotation; Docker restarts crashed containers. Health checks return 503 when MongoDB is unreachable, so a broken instance stops getting traffic. |
| Zero-surprise containers | Multi-stage images running as non-root, graceful `SIGTERM` shutdown in under 1 s, Redis AOF persistence, an index `migrate` job before the API starts, and only Nginx exposed to the host. |
| Letting strangers into the admin panel safely | Shared demo admin is read-only at the middleware level (every non-GET is `403`), plus a check on the one admin power outside it (cancelling others' orders). Personal data is masked for it, and CI asserts it can't write. |
| Shipping without breaking production | GitHub Actions runs a full Docker smoke test, then deploys an immutable release over SSH: atomic symlink switch, rolling restart with health checks, and automatic rollback. |
| Bad input | Every body and query is validated with Zod. One central error handler maps Mongoose errors to clean 4xx responses. |

## Tech stack

- **Frontend:** React 19, React Router 7, Axios, Vite
- **Backend:** Node.js, Express 5, Mongoose 9, Zod, JWT, bcrypt, Helmet
- **Database & cache:** MongoDB, Redis (ioredis, Lua scripts)
- **Background jobs & real-time:** BullMQ, Nodemailer, Socket.io (+ Redis adapter)
- **DevOps:** Docker (multi-stage, non-root), docker-compose, Nginx (load balancing, WebSockets, caching)
- **Cloud & CI/CD:** AWS EC2, MongoDB Atlas, Let's Encrypt (certbot), systemd, GitHub Actions
- **Testing:** k6 load tests (also run inside Docker)

## Project structure

```
ShopSwift/
├── .github/workflows/      # CI/CD: Docker smoke test → deploy to EC2
├── deploy/                 # production: systemd units, Nginx site, release + deploy scripts
├── docker-compose.yml      # full stack: mongo, redis, migrate, api ×3, worker, web
├── client/                 # React + Vite SPA (Dockerfile + nginx.conf = the edge)
│   └── src/
│       ├── api/            # axios instance + token refresh interceptor
│       ├── context/        # Auth and Cart state
│       ├── components/     # Navbar, ProductCard, shared UI
│       ├── pages/          # shop pages + admin/ panel
│       └── realtime.js     # Socket.io client + versioned live stock
├── server/                 # Express REST API + worker (one Dockerfile for both)
│   └── src/
│       ├── config/         # env, MongoDB and Redis connections
│       ├── models/         # User, Product, Cart, Order, FlashSale
│       ├── controllers/    # request handlers
│       ├── services/       # flash-sale engine (Lua), mailer
│       ├── routes/         # route definitions
│       ├── middleware/     # auth, rate limiting, validation, errors
│       ├── validators/     # zod schemas
│       ├── queues/         # BullMQ producers
│       ├── realtime/       # Socket.io server
│       ├── emails/         # email templates
│       ├── utils/cache.js  # Redis cache-aside helpers
│       ├── scripts/        # index sync + query benchmark
│       ├── worker.js       # background worker process
│       └── seed.js         # demo data
├── loadtest/               # k6 load tests (browsing + flash-sale rush)
└── docs/                   # PERFORMANCE.md (benchmarks) · DEPLOYMENT.md (production)
```

## Local development (without Docker)

**Prerequisites:** Node.js 20+, MongoDB and Redis:
```bash
docker run -d -p 27017:27017 --name mongo mongo:8
docker run -d -p 6379:6379 --name redis redis:7
```
Without Redis the shop still works (no cache, no rate limiting), but flash sales and background emails need it.

```bash
# 1. API
cd server
cp .env.example .env        # then set your own JWT secrets
npm install
npm run seed -- --fresh     # demo users + products
npm run dev                 # http://localhost:5000

# 2. Worker (new terminal): emails + flash-sale settlement
cd server
npm run dev:worker

# 3. Client (new terminal)
cd client
npm install
npm run dev                 # http://localhost:5173
```

**Demo accounts**

| Role | Email | Password |
|---|---|---|
| Admin | `admin@shopswift.dev` | `admin123` (local only; production uses a private password) |
| User | `user@shopswift.dev` | `user123` |

**Performance scripts** (inside `server/`)

| Command | What it does |
|---|---|
| `npm run seed -- --fresh --count=50000` | Generates a large catalog |
| `npm run bench:queries` | Compares `explain()` stats and timings with and without indexes |
| `npm run indexes:sync` | Creates indexes (run on deploy; autoIndex is off in production) |
| `npm run seed -- --load-users=500` | Creates throwaway buyers for the flash-sale test |
| `k6 run loadtest/products.js` | Browsing load test (see [loadtest/](loadtest/README.md)) |
| `k6 run loadtest/flash-sale.js` | 500 buyers rush a 50-unit flash sale |

## API overview

| Method | Endpoint | Access |
|---|---|---|
| POST | `/api/auth/register` · `/login` · `/refresh` · `/logout` | Public |
| POST | `/api/auth/logout-all` · GET `/api/auth/me` | User |
| GET | `/api/products?keyword=&category=&minPrice=&maxPrice=&sort=&page=&limit=` | Public |
| GET | `/api/products/:idOrSlug` · `/api/products/categories` | Public |
| POST / PATCH / DELETE | `/api/products` · `/api/products/:id` | Admin |
| GET / DELETE | `/api/cart` | User |
| POST / PATCH / DELETE | `/api/cart/items` · `/api/cart/items/:productId` | User |
| POST | `/api/orders` | User |
| GET | `/api/orders/mine` · `/api/orders/:id` | User (owner) / Admin |
| PATCH | `/api/orders/:id/pay` · `/api/orders/:id/cancel` | User (owner) |
| GET · PATCH | `/api/orders` · `/api/orders/:id/status` | Admin |
| GET · PATCH | `/api/admin/stats` · `/api/admin/users` · `/api/admin/users/:id/role` · `/api/admin/queues` | Admin |
| GET | `/api/flash-sales` · `/api/flash-sales/:id` (with live remaining stock) | Public |
| POST | `/api/flash-sales/:id/claim` | User |
| POST · DELETE | `/api/flash-sales` · `/api/flash-sales/:id` (create / cancel) | Admin |
| WS | `flash:watch` → `flash:stock { saleId, remaining, version }` | Public |
| GET | `/api/health` (DB + Redis status) | Public |

## Roadmap

- [x] **Phase 1:** Core MERN: auth, products, cart, orders, admin panel
- [x] **Phase 2:** Performance: MongoDB compound and text indexes (with `explain()` before/after), Redis cache-aside for products, k6 load tests
- [x] **Phase 3:** System design: Redis atomic stock for flash sales, Redis rate limiter, BullMQ worker for emails, Socket.io live stock
- [x] **Phase 4:** DevOps: Docker and docker-compose, Nginx reverse proxy and load balancer across 3 API instances
- [x] **Phase 5:** Deployment: AWS EC2, HTTPS with Let's Encrypt, GitHub Actions CI/CD, demo mode

## License

MIT
