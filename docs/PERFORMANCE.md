# Performance

Every number here comes from a script in this repo, so it can be reproduced.

**Setup:** 50,016 products (`npm run seed -- --fresh --count=50000`), MongoDB 8 in Docker on a Windows 11 laptop, API and database on the same machine.

## 1. MongoDB indexes

Run with `npm run bench:queries`. The script drops the secondary indexes, measures each real shop query with `explain('executionStats')` plus a median of 30 timed runs, recreates the indexes and measures again.

| Query | Before (no index) | After (indexed) | Median time | Speed-up |
|---|---|---|---|---|
| Home page (newest)<br><sub>`GET /products`</sub> | 50,016 docs · `SORT > COLLSCAN` | 12 docs · `IXSCAN(isActive_1_createdAt_-1)` | 30.70 → 1.95 ms | **15.7×** |
| Category page<br><sub>`?category=electronics`</sub> | 50,016 docs · `SORT > COLLSCAN` | 12 docs · `IXSCAN(isActive_1_category_1_createdAt_-1)` | 27.24 → 2.10 ms | **13.0×** |
| Category + price range, cheapest first<br><sub>`?category=fashion&minPrice=1000&maxPrice=3000&sort=price_asc`</sub> | 50,016 docs · `SORT > COLLSCAN` | 12 docs · `IXSCAN(isActive_1_category_1_price_1)` | 25.65 → 1.99 ms | **12.9×** |
| Most expensive first<br><sub>`?sort=price_desc`</sub> | 50,016 docs · `SORT > COLLSCAN` | 12 docs · `IXSCAN(isActive_1_price_1)` | 30.41 → 1.95 ms | **15.6×** |
| Top rated<br><sub>`?sort=rating`</sub> | 50,016 docs · `SORT > COLLSCAN` | 12 docs · `IXSCAN(isActive_1_rating_-1)` | 30.15 → 1.84 ms | **16.4×** |
| Keyword search<br><sub>`?keyword=speaker`</sub> | 50,016 docs · `$regex` + `COLLSCAN` | 12,500 docs · `TEXT_MATCH(product_text_search)` | 50.14 → 16.83 ms | **3.0×** |
| Admin low-stock alert<br><sub>`GET /admin/stats`</sub> | 50,016 docs · `SORT > COLLSCAN` | 10 docs · `IXSCAN(isActive_1_stock_1)` | 34.31 → 1.83 ms | **18.8×** |

**Documents examined across all 7 queries: 350,112 → 12,570 (96.4% less).**

### Why these indexes

- **ESR rule (Equality → Sort → Range).** `{ isActive, category, price }` serves "category = X, price between A and B, sorted by price" from the index alone. MongoDB reads exactly 12 entries and stops, with no in-memory `SORT` stage.
- `isActive` leads every index because every public query filters on it.
- **Keyword search** moved from an unanchored `$regex` (which can never use an index) to a weighted **text index** (`name: 10, brand: 5, description: 1`).
- **Write cost.** 7 indexes on products is acceptable because the catalog is read far more than it is written. Orders get only the 3 indexes their pages need.
- **Production.** `autoIndex` is disabled in production, because building an index on startup can block a large collection. Indexes are created on purpose with `npm run indexes:sync` during deploy.

### Known limits

- **Keyword search on common words.** "speaker" matches 1 in 8 products, so 12,500 documents are fetched and then sorted by date. Next steps would be Atlas Search, or sorting by relevance score with a cap.
- **Text search matches whole words and their stems**, so "speakers" matches "speaker". It does not match partial words: "spea" will not find "speaker". Autocomplete would need Atlas Search or an n-gram index.
- **Deep pages** (`?page=2000`) still pay for `skip()`. Cursor-based pagination (`?after=<lastId>`) would fix that if it ever matters.

## 2. Redis cache (cache-aside)

Product listings, product pages and categories are cached in Redis (`server/src/utils/cache.js`). Every response carries an `X-Cache: HIT | MISS | BYPASS` header so the cache can be watched live.

| Design choice | Why |
|---|---|
| **Cache-aside** with a 60s TTL (+10% random jitter) | Simple and safe. Jitter stops thousands of keys written at the same moment from all expiring at the same moment. |
| **Versioned keys** (`products:v7:list:...`). Admin writes run `INCR cache:version:products` | Invalidates every cached listing in O(1), without `KEYS`/`SCAN`, and works across many API instances. |
| **Request coalescing** (in-flight promise map) | Stops a cache stampede. Measured: **50 concurrent requests for an uncached page caused ~1 MongoDB query instead of 50.** |
| **Fail-open**: if Redis is down, the API reads from MongoDB (`X-Cache: BYPASS`) and reconnects in the background | The cache is an optimization, never a single point of failure. Tested by stopping Redis mid-traffic: every request still returned 200. |
| **Admins bypass the cache** | The admin panel always sees fresh data, including hidden products. |
| **Orders do not invalidate the cache** | During a flash sale every purchase would wipe the cache exactly when it matters most. Displayed stock can be up to 60s old, but this is safe: cart and checkout always check stock atomically in MongoDB. Live stock is a Phase 3 item. |

## 3. Load tests (k6)

Script: [`loadtest/products.js`](../loadtest/products.js). Traffic mix: 25% home page, 25% category pages, 15% filtered/sorted listings, 25% product pages (skewed towards popular products, as in a real sale) and 10% keyword search. A single Node.js API process; k6, MongoDB and Redis all ran on the same laptop.

Three setups, same data (50,016 products):
- **A**: no compound indexes, no cache (only `_id`, `slug` and the text index, so search still works)
- **B**: compound indexes, no cache
- **C**: compound indexes plus Redis cache

### Realistic traffic: 100 shoppers, 0–0.5s think time, 30s sustained

| Setup | Requests/sec | Median | p95 | p99 | Errors | Cache hit rate |
|---|---|---|---|---|---|---|
| A: no indexes, no cache | 64 | 1,044 ms | 2,399 ms | 2,815 ms | 0% | — |
| B: indexes | 310 | 12.5 ms | 48.9 ms | 78.6 ms | 0% | — |
| C: indexes + Redis | 326 | **3.8 ms** | **6.7 ms** | **11.2 ms** | 0% | **97.7%** |

**p95 latency: 2,399 ms → 6.7 ms (358× faster).** Requests/sec is similar for B and C here because the shoppers' think time limits how fast requests arrive; the stress test below shows the real capacity.

### Capacity (stress) test: 50 users, no think time, 20s sustained

| Setup | Max throughput | Median | p95 | p99 | Errors | Cache hit rate |
|---|---|---|---|---|---|---|
| A: no indexes, no cache | 63 req/s | 601 ms | 1,411 ms | 1,692 ms | 0% | — |
| B: indexes | 462 req/s | 91 ms | 131 ms | 157 ms | 0% | — |
| C: indexes + Redis | **1,305 req/s** | **27 ms** | **49 ms** | **61 ms** | 0% | **99.3%** |

**Throughput: 63 → 1,305 req/s (20.7×)** on a single Node process. Indexes gave 7.3×; Redis gave another 2.8× on top.

### How to reproduce

```bash
cd server
npm run seed -- --fresh --count=50000
npm start                                       # with REDIS_URL set (or CACHE_ENABLED=false for setup B)
k6 run loadtest/products.js                     # realistic traffic (run from the repo root)
k6 run -e THINK=0 -e VUS=50 loadtest/products.js  # capacity test
```

## 4. Flash sale under a rush (k6)

Script: [`loadtest/flash-sale.js`](../loadtest/flash-sale.js). An admin creates a sale of **50 units**; **500 buyers** log in during the seconds before it opens, then all click "Buy now" within the same ~100 ms. Every winner immediately tries to buy a second unit.

| Check | Result |
|---|---|
| Orders created | **50 of 50**: exactly the units on sale, never more |
| Distinct buyers among winners | **50** (per-customer limit of 1 held) |
| Losers | **450 × `409 Sold out!`** |
| Winners trying to buy twice | **50 of 50 blocked** by the per-customer limit |
| Errors (5xx / unexpected) | **0** |
| Units left at the end | **0** |
| MongoDB queries from the 450 losing requests | **0**: Redis rejects them before MongoDB is ever touched |

Verified independently in MongoDB after the test: 50 orders, 50 units, 50 distinct users.

### How it works

- **Atomic claim in Redis (Lua).** One script checks the sale window (using Redis `TIME`), the per-customer limit and the stock, then decrements. Redis runs scripts one at a time, so concurrent buyers are serialized without locks, and the sale can never oversell.
- **Only winners reach MongoDB.** The claim route uses stateless JWT auth (no user lookup), so a rejected request costs one Redis call. A failed order write releases the units back with a compensating script.
- **Inventory is carved out up front.** Creating a sale moves its units out of normal stock with an atomic conditional update, so the regular shop and the sale can't sell the same unit.
- **Settlement.** A delayed BullMQ job returns unsold units after the sale ends. Because delayed jobs live in Redis, the worker also sweeps MongoDB every minute for ended, unsettled sales. Settlement uses a compare-and-set on `settledAt`, so it runs exactly once.
- **Redis data loss is survivable.** Sale state is rebuilt from MongoDB orders on startup or on the first claim. Tested by wiping Redis mid-sale: the remaining stock and each buyer's purchase count were restored correctly.
- **Live stock with versions.** Every stock change increments a version in the same Lua script. Socket.io events carry it, and clients ignore anything older. Without it, concurrent purchases produced out-of-order updates (observed: `5,3,2,1,0,4`, ending on a stale "4 left"). The Redis adapter delivers events across API instances (tested: purchase on instance A → update on a client connected to instance B).

### Claim latency, and a profiling win

| | Median | p95 | p99 |
|---|---|---|---|
| First run | 2,354 ms | 2,861 ms | 2,936 ms |
| After the JWT fix | **1,083 ms** | **1,376 ms** | **1,480 ms** |

A CPU profile taken during the rush showed **a third of the server's time inside `jsonwebtoken`**. Given a plain-string secret, the library first tries to parse it as a PEM public key (a failing OpenSSL call) before falling back to HMAC. Passing a pre-built `KeyObject` made token verification **19× faster (1.54 ms → 0.079 ms)**. This affects every authenticated request in the API, not just flash sales.

**Known limit:** p95 is still above the 500 ms target. All 500 requests land on **one** Node.js process within ~100 ms on a Windows laptop (where even `/health` costs ~1.2 ms of CPU per request), so they queue. Phase 4 runs several API instances behind Nginx, on Linux containers, and this test will be re-run there.

## 5. Rate limiting

A sliding-window limiter in one atomic Lua script on a Redis sorted set (`server/src/middleware/rateLimit.js`), using Redis `TIME` so every API instance shares one clock and counter. Verified under concurrency:

| Test | Result |
|---|---|
| 30 simultaneous wrong-password logins for one account (limit 10 / 15 min) | exactly **10 reached the password check, 20 got `429`** |
| A different account from the same IP right after | still allowed (key is IP + email) |
| 20 simultaneous sign-ups from one IP (limit 5 / hour) | exactly **5 created, 15 got `429`** |
| Redis stopped | requests allowed (fails open), warning logged once |

## 6. Background jobs (BullMQ)

| Test | Result |
|---|---|
| Order placed with the worker running | email sent by the worker; checkout returned in ~50 ms |
| Worker stopped, order placed | job waited in Redis; delivered as soon as the worker restarted |
| SMTP server unreachable | retried with exponential backoff (2s, 4s, 8s…), up to 5 attempts |
| Redis down during checkout | order still succeeded; the email was logged as not queued |

**Known limit:** if Redis is down at the moment an order is placed, that confirmation email is lost (it is logged). Guaranteed delivery would need the *outbox pattern*: write the job to MongoDB in the same transaction as the order, then relay it to the queue.

## 7. Containers and horizontal scaling (Phase 4)

The full stack in Docker (`docker compose up`): Nginx in front of N API replicas, plus MongoDB, Redis and the worker. **k6 itself runs as a container on the same Docker network** and goes through Nginx (`http://web:8080`), like real traffic. Same laptop as before: everything (databases, Nginx, API replicas *and* k6) shares 12 CPUs inside Docker Desktop's Linux VM.

### Scaling the API: 1 → 3 → 6 replicas

| API replicas | Browse capacity (50 users, no think time) | Browse p95 | Flash rush claim p95 (500 buyers, 50 units) | Flash correctness |
|---|---|---|---|---|
| 1 | 1,008 req/s | 58.3 ms | 1,050 ms | 50 won · 450 sold out · 0 errors |
| 3 | **1,787 req/s** (1.8×) | **33.1 ms** | **648 ms** | 50 won · 450 sold out · 0 errors |
| 6 | 1,909 req/s (1.9×) | 42.5 ms | **516 ms** | 50 won · 450 sold out · 0 errors |

- Correctness doesn't depend on the number of instances: every run produced exactly 50 orders. All replicas claim through the same Redis Lua script, and the rate limiter and cache are shared through Redis too.
- Scaling flattens after 3 replicas because the **machine** becomes the bottleneck, not the code: MongoDB, Redis, Nginx and k6 compete for the same 12 CPUs. On separate servers, each replica would add close to its full capacity.
- The flash-sale claim p95 went **2,861 ms → 516 ms** over Phases 3–4: Windows-native single process → JWT fix (1,376 ms) → Linux container (1,050 ms) → 6 replicas (516 ms). The 500 ms target is not quite met on this laptop.

### Failover: a replica dies under load

100 shoppers browsing for 30 s; one of 3 API containers was killed with `SIGKILL` halfway through.

| Requests | Failed | p95 |
|---|---|---|
| 14,837 | **0** | 7.2 ms |

Nginx logged the requests that were in flight on the dead instance (`connection reset by peer`, `connection refused`), retried them on a healthy replica (`proxy_next_upstream`), and marked the instance down. Only idempotent requests are retried, so a failover can never place an order twice.

A crash *inside* a container (Node process killed) was restarted by Docker automatically and was **healthy again in ~7 s**.

### Findings while building it

| Problem | Cause | Fix |
|---|---|---|
| A server that couldn't bind its port kept running and looked healthy | **Express 5** passes `listen` errors to the callback instead of throwing; the callback ignored its argument | Exit with code 1 on a listen error, so Docker restarts it |
| Graceful shutdown could take up to 65 s (Docker kills after 10 s) | Keep-alive connections (65 s, set for the load balancer) held `server.close()` open | `closeIdleConnections()` plus an 8 s forced-exit safety net. Measured `docker stop`: **0.9 s, exit code 0** |
| Socket.io polling failed with `400 Session ID unknown` behind Nginx | `hash $remote_addr consistent` places servers on its ring by **name**, and all replicas share one name (`api:5000`). Measured 0/30 sessions kept on one instance | `ip_hash`: **30/30** |
| A Redis restart wiped flash-sale state and queued jobs (Phase 3) | No persistence | Redis AOF (`appendfsync everysec`). Verified: stock and buyer list survived a restart mid-sale |
| Flash-sale indexes never created in production | The new model was missing from `indexes:sync` | Added; the `migrate` job now creates them before the API starts |
